import { Router, Request, Response } from 'express';
import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { upload } from '../middleware/upload.js';
import { processFile } from '../../pipeline.js';
import { logger } from '../../utils/logger.js';
import type { ExtractionResult } from '../../types/cutlist.js';

const OUTPUT_DIR = path.join(process.cwd(), 'output');

// In-memory job store (Redis for queue, memory for results in this implementation)
const jobResults = new Map<string, { status: 'pending' | 'processing' | 'done' | 'failed'; result?: ExtractionResult; error?: string }>();

let extractQueue: Queue | undefined;
let extractWorker: Worker | undefined;

function getRedis(): IORedis | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  try {
    return new IORedis(url, { maxRetriesPerRequest: null });
  } catch {
    return null;
  }
}

function setupQueue(redis: IORedis): void {
  extractQueue = new Queue('extract', { connection: redis });

  extractWorker = new Worker(
    'extract',
    async (job: Job) => {
      const { jobId, filePath, stockLength, kerfWidth } = job.data as {
        jobId: string; filePath: string; stockLength: number; kerfWidth: number;
      };
      jobResults.set(jobId, { status: 'processing' });
      const result = await processFile(filePath, {
        stockLength,
        kerfWidth,
        outputDir: OUTPUT_DIR,
        formats: ['json', 'csv', 'pdf'],
      });
      jobResults.set(jobId, { status: 'done', result });
      // Cleanup uploaded tmp file
      try { fs.unlinkSync(filePath); } catch {}
    },
    { connection: redis }
  );

  extractWorker.on('failed', (job, err) => {
    if (job) {
      const jobId = (job.data as { jobId: string }).jobId;
      jobResults.set(jobId, { status: 'failed', error: err.message });
      try { fs.unlinkSync((job.data as { filePath: string }).filePath); } catch {}
    }
  });
}

export function createExtractRouter(): Router {
  const router = Router();
  const redis = getRedis();
  if (redis) setupQueue(redis);

  // POST /api/extract
  router.post('/extract', upload.single('drawing'), async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'No drawing file uploaded (field name: "drawing")' });
      return;
    }

    const jobId = uuidv4();
    const stockLength = parseInt(String(req.query.stock ?? process.env.STOCK_LENGTH_MM ?? '6000'));
    const kerfWidth = parseInt(String(req.query.kerf ?? process.env.KERF_MM ?? '3'));

    jobResults.set(jobId, { status: 'pending' });

    if (extractQueue) {
      await extractQueue.add('extract', { jobId, filePath: req.file.path, stockLength, kerfWidth });
    } else {
      // Process inline if no Redis
      (async () => {
        jobResults.set(jobId, { status: 'processing' });
        try {
          const result = await processFile(req.file!.path, {
            stockLength, kerfWidth, outputDir: OUTPUT_DIR, formats: ['json', 'csv', 'pdf'],
          });
          jobResults.set(jobId, { status: 'done', result });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          jobResults.set(jobId, { status: 'failed', error: msg });
        } finally {
          try { fs.unlinkSync(req.file!.path); } catch {}
        }
      })();
    }

    res.status(202).json({ jobId, status: 'pending' });
  });

  // GET /api/jobs/:id
  router.get('/jobs/:id', (req: Request, res: Response) => {
    const job = jobResults.get(req.params.id);
    if (!job) { res.status(404).json({ error: 'Job not found' }); return; }
    res.json({ jobId: req.params.id, status: job.status, error: job.error });
  });

  // GET /api/jobs/:id/cutlist
  router.get('/jobs/:id/cutlist', (req: Request, res: Response) => {
    const job = jobResults.get(req.params.id);
    if (!job) { res.status(404).json({ error: 'Job not found' }); return; }
    if (job.status !== 'done') { res.status(409).json({ error: `Job status: ${job.status}` }); return; }
    res.json(job.result);
  });

  // GET /api/jobs/:id/csv
  router.get('/jobs/:id/csv', (req: Request, res: Response) => {
    const job = jobResults.get(req.params.id);
    if (!job?.result) { res.status(404).json({ error: 'Result not available' }); return; }
    const baseName = job.result.cutList.drawingRef ?? path.basename(job.result.sourceFile, path.extname(job.result.sourceFile));
    const csvPath = path.join(OUTPUT_DIR, `${baseName}.csv`);
    if (!fs.existsSync(csvPath)) { res.status(404).json({ error: 'CSV not found' }); return; }
    res.download(csvPath);
  });

  // GET /api/jobs/:id/pdf
  router.get('/jobs/:id/pdf', (req: Request, res: Response) => {
    const job = jobResults.get(req.params.id);
    if (!job?.result) { res.status(404).json({ error: 'Result not available' }); return; }
    const baseName = job.result.cutList.drawingRef ?? path.basename(job.result.sourceFile, path.extname(job.result.sourceFile));
    const pdfPath = path.join(OUTPUT_DIR, `${baseName}.pdf`);
    if (!fs.existsSync(pdfPath)) { res.status(404).json({ error: 'PDF not found' }); return; }
    res.download(pdfPath);
  });

  return router;
}
