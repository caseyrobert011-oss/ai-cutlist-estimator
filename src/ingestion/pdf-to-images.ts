import { fromPath } from 'pdf2pic';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { logger } from '../utils/logger.js';

export interface PageImage {
  pageNumber: number;
  imagePath: string;
}

export async function pdfToImages(
  pdfPath: string,
  dpi = 300
): Promise<PageImage[]> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fabricator-'));
  logger.debug({ pdfPath, dpi, tmpDir }, 'Converting PDF to images');

  const converter = fromPath(pdfPath, {
    density: dpi,
    saveFilename: 'page',
    savePath: tmpDir,
    format: 'png',
    width: Math.round((210 / 25.4) * dpi), // A4 width at given DPI
    height: Math.round((297 / 25.4) * dpi), // A4 height — pdf2pic auto-scales
  });

  // Get page count by attempting conversion with bulk option
  const result = await converter.bulk(-1, { responseType: 'image' });

  const pages: PageImage[] = result
    .filter((r) => r.path)
    .map((r, i) => ({
      pageNumber: i + 1,
      imagePath: r.path as string,
    }));

  logger.info({ pdfPath, pageCount: pages.length }, 'PDF converted to images');
  return pages;
}

export function cleanupTmpImages(images: PageImage[]): void {
  for (const img of images) {
    try {
      fs.unlinkSync(img.imagePath);
      const dir = path.dirname(img.imagePath);
      // Remove tmp dir if empty
      if (fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
      }
    } catch {
      // Best-effort cleanup
    }
  }
}
