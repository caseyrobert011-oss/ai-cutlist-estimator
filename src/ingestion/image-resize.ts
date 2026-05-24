import sharp from 'sharp';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { logger } from '../utils/logger.js';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 4096;

export async function ensureImageWithinLimits(imagePath: string): Promise<string> {
  const stat = fs.statSync(imagePath);
  if (stat.size <= MAX_SIZE_BYTES) return imagePath;

  logger.info(
    { imagePath, sizeMB: (stat.size / 1024 / 1024).toFixed(2) },
    'Resizing oversized image'
  );

  const meta = await sharp(imagePath).metadata();
  const w = meta.width ?? MAX_DIMENSION;
  const h = meta.height ?? MAX_DIMENSION;

  const scaleFactor = Math.sqrt(MAX_SIZE_BYTES / stat.size) * 0.9;
  const newW = Math.round(w * scaleFactor);
  const newH = Math.round(h * scaleFactor);

  const tmpPath = path.join(
    os.tmpdir(),
    `resized-${Date.now()}-${path.basename(imagePath)}`
  );

  await sharp(imagePath)
    .resize(Math.min(newW, MAX_DIMENSION), Math.min(newH, MAX_DIMENSION), {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .png({ compressionLevel: 9 })
    .toFile(tmpPath);

  logger.info({ tmpPath }, 'Image resized successfully');
  return tmpPath;
}

export async function imageToBase64(imagePath: string): Promise<string> {
  const resizedPath = await ensureImageWithinLimits(imagePath);
  const buffer = fs.readFileSync(resizedPath);
  if (resizedPath !== imagePath) {
    fs.unlinkSync(resizedPath);
  }
  return buffer.toString('base64');
}
