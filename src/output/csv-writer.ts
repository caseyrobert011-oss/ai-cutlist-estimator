import * as fs from 'fs';
import * as path from 'path';
import type { ExtractionResult, Part } from '../types/cutlist';

const HEADERS = [
  'partNo',
  'description',
  'material',
  'profile',
  'size',
  'length',
  'qty',
  'totalLength',
  'operations',
];

function escapeCsv(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function partToRow(part: Part): string {
  const totalLength = part.length * part.qty;
  return [
    part.partNo,
    part.description,
    part.material,
    part.profile,
    part.size,
    part.length,
    part.qty,
    totalLength,
    part.operations.join('; '),
  ]
    .map(escapeCsv)
    .join(',');
}

export function writeCsv(result: ExtractionResult, outputDir: string): string {
  fs.mkdirSync(outputDir, { recursive: true });
  const baseName = result.cutList.drawingRef ?? path.basename(result.sourceFile, path.extname(result.sourceFile));
  const outPath = path.join(outputDir, `${baseName}.csv`);

  const lines = [HEADERS.join(','), ...result.cutList.parts.map(partToRow)];
  fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
  return outPath;
}
