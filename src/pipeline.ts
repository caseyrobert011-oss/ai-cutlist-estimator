import * as path from 'path';
import * as fs from 'fs';
import { validateFile } from './ingestion/file-validator';
import { pdfToImages, cleanupTmpImages } from './ingestion/pdf-to-images';
import { imageToBase64 } from './ingestion/image-resize';
import { ClaudeClient } from './extraction/claude-client';
import { normaliseToMm, validatePartLengths } from './extraction/unit-normaliser';
import { nestParts } from './nesting/ffd-engine';
import { calculateSheetYield } from './nesting/sheet-yield';
import { writeJson } from './output/json-writer';
import { writeCsv } from './output/csv-writer';
import { writePdfReportAsync } from './output/pdf-report';
import { logger } from './utils/logger';
import type { CutList, ExtractionResult, Part } from './types/cutlist';

export interface PipelineOptions {
  stockLength?: number;
  kerfWidth?: number;
  outputDir?: string;
  formats?: Array<'json' | 'csv' | 'pdf'>;
}

function mergeMultiPageResults(pages: CutList[]): CutList {
  if (pages.length === 1) return pages[0];

  const base = pages[0];
  const partMap = new Map<string, Part>();

  for (const page of pages) {
    for (const part of page.parts) {
      const existing = partMap.get(part.partNo);
      if (!existing) {
        partMap.set(part.partNo, part);
      } else {
        // Keep the entry with more detail (longer description or more operations)
        const existingScore = existing.description.length + existing.operations.length * 5;
        const newScore = part.description.length + part.operations.length * 5;
        if (newScore > existingScore) {
          partMap.set(part.partNo, part);
        }
      }
    }
  }

  const allNotes = [...new Set(pages.flatMap((p) => p.generalNotes))];
  const minConfidence = Math.min(...pages.map((p) => p.confidence));

  return {
    ...base,
    parts: Array.from(partMap.values()),
    generalNotes: allNotes,
    confidence: minConfidence,
  };
}

function getMediaType(imagePath: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  const ext = path.extname(imagePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

export async function processFile(
  filePath: string,
  options: PipelineOptions = {}
): Promise<ExtractionResult> {
  const {
    stockLength = parseInt(process.env.STOCK_LENGTH_MM ?? '6000'),
    kerfWidth = parseInt(process.env.KERF_MM ?? '3'),
    outputDir = path.join(process.cwd(), 'output'),
    formats = ['json', 'csv', 'pdf'],
  } = options;

  logger.info({ filePath }, 'Processing file');

  const fileInfo = validateFile(filePath);
  const client = new ClaudeClient();

  let pageImages: Array<{ pageNumber: number; imagePath: string }> = [];
  let isTmpImages = false;

  try {
    if (fileInfo.format === 'pdf') {
      pageImages = await pdfToImages(filePath);
      isTmpImages = true;
    } else {
      pageImages = [{ pageNumber: 1, imagePath: filePath }];
    }

    const totalPages = pageImages.length;
    const pageResults: CutList[] = [];

    for (const page of pageImages) {
      logger.info({ page: page.pageNumber, total: totalPages }, 'Extracting page');
      const base64 = await imageToBase64(page.imagePath);
      const mediaType = getMediaType(page.imagePath);
      const raw = await client.extractFromImage(base64, mediaType, page.pageNumber, totalPages);
      pageResults.push(raw);
    }

    let merged = mergeMultiPageResults(pageResults);
    merged = normaliseToMm(merged);

    const { valid, rejected } = validatePartLengths(merged.parts);
    if (rejected.length > 0) {
      logger.warn(
        { rejected: rejected.map((p) => ({ partNo: p.partNo, length: p.length })) },
        'Parts rejected due to invalid length'
      );
    }
    merged.parts = valid;

    const flaggedForReview = merged.confidence < 0.7;
    const reviewReason = flaggedForReview
      ? `Confidence ${Math.round(merged.confidence * 100)}% is below 70% threshold`
      : undefined;

    if (flaggedForReview) {
      logger.warn({ confidence: merged.confidence, reviewReason }, 'Drawing flagged for human review');
    }

    const nesting = nestParts(merged.parts, stockLength, kerfWidth);
    const sheetYield = calculateSheetYield(merged.parts);

    const result: ExtractionResult = {
      sourceFile: filePath,
      pages: totalPages,
      cutList: merged,
      nesting,
      sheetYield,
      flaggedForReview,
      reviewReason,
      extractedAt: new Date().toISOString(),
    };

    const written: string[] = [];
    if (formats.includes('json')) written.push(writeJson(result, outputDir));
    if (formats.includes('csv')) written.push(writeCsv(result, outputDir));
    if (formats.includes('pdf')) written.push(await writePdfReportAsync(result, outputDir));

    logger.info({ written }, 'Output files written');
    return result;
  } finally {
    if (isTmpImages) cleanupTmpImages(pageImages);
  }
}

export async function processBatch(
  files: string[],
  options: PipelineOptions = {},
  concurrency = 3
): Promise<{ results: ExtractionResult[]; errors: Array<{ file: string; error: string }> }> {
  const results: ExtractionResult[] = [];
  const errors: Array<{ file: string; error: string }> = [];

  // Process in chunks of `concurrency`
  for (let i = 0; i < files.length; i += concurrency) {
    const chunk = files.slice(i, i + concurrency);
    const settled = await Promise.allSettled(chunk.map((f) => processFile(f, options)));

    for (let j = 0; j < settled.length; j++) {
      const res = settled[j];
      if (res.status === 'fulfilled') {
        results.push(res.value);
      } else {
        const err = res.reason instanceof Error ? res.reason.message : String(res.reason);
        errors.push({ file: chunk[j], error: err });
        logger.error({ file: chunk[j], error: err }, 'File processing failed');
      }
    }
  }

  return { results, errors };
}

export async function validateExistingJson(jsonPath: string): Promise<void> {
  const { safeValidateCutList } = await import('./extraction/response-validator');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  const cutListRaw = (raw as ExtractionResult).cutList ?? raw;
  const result = safeValidateCutList(cutListRaw);
  if (result.success) {
    logger.info({ jsonPath }, 'Validation passed');
  } else {
    logger.error({ jsonPath, error: result.error }, 'Validation failed');
    throw new Error(`Validation failed: ${result.error}`);
  }
}
