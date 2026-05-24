import express from 'express';
import { createExtractRouter } from './routes/extract.js';
import { logger } from '../utils/logger.js';

// Load .env if present
import * as fs from 'fs';
import * as nodePath from 'path';

try {
  const envPath = nodePath.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in process.env)) process.env[key] = value;
    }
  }
} catch {}

const app = express();
const PORT = parseInt(process.env.PORT ?? '3000');

app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api', createExtractRouter());

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({ error: err.message });
});

app.listen(PORT, () => {
  logger.info({ port: PORT }, 'Fabricator API server started');
});

export default app;
