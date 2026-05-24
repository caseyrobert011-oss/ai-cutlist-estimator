import * as fs from 'fs';
import * as path from 'path';
import type { ExtractionResult } from '../types/cutlist';

export function writeJson(result: ExtractionResult, outputDir: string): string {
  fs.mkdirSync(outputDir, { recursive: true });
  const fileName = `${result.cutList.drawingRef ?? path.basename(result.sourceFile, path.extname(result.sourceFile))}.json`;
  const outPath = path.join(outputDir, fileName);
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf-8');
  return outPath;
}
