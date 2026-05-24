import * as fs from 'fs';
import * as path from 'path';
import { logger } from '../utils/logger.js';

export type SupportedFormat = 'pdf' | 'png' | 'jpg' | 'tiff' | 'webp';

const SUPPORTED_EXTENSIONS: Record<string, SupportedFormat> = {
  '.pdf': 'pdf',
  '.png': 'png',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.tiff': 'tiff',
  '.tif': 'tiff',
  '.webp': 'webp',
};

const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

export interface FileInfo {
  filePath: string;
  format: SupportedFormat;
  sizeBytes: number;
  oversized: boolean;
  baseName: string;
}

export function validateFile(filePath: string): FileInfo {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();
  const format = SUPPORTED_EXTENSIONS[ext];
  if (!format) {
    throw new Error(
      `Unsupported file format "${ext}". Supported: ${Object.keys(SUPPORTED_EXTENSIONS).join(', ')}`
    );
  }

  const stat = fs.statSync(filePath);
  const oversized = stat.size > MAX_SIZE_BYTES;
  if (oversized) {
    logger.warn(
      { filePath, sizeMB: (stat.size / 1024 / 1024).toFixed(2) },
      'File exceeds 5MB — will auto-resize'
    );
  }

  return {
    filePath,
    format,
    sizeBytes: stat.size,
    oversized,
    baseName: path.basename(filePath, ext),
  };
}
