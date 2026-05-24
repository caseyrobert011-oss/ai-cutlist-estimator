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

  const lines: string[] = [
    HEADERS.join(','),
    ...result.cutList.parts.map(partToRow),
  ];

  // Sheet yield summary
  const sy = result.sheetYield;
  if (sy.groups.length > 0) {
    lines.push('');
    lines.push(`SHEET YIELD (${sy.sheetWidthFt}ft x ${sy.sheetHeightFt}ft sheets @ ${Math.round(sy.efficiency * 100)}% efficiency)`);
    lines.push('material,totalAreaMm2,sheetsRequired,wasteAreaMm2,efficiencyPct');
    for (const g of sy.groups) {
      lines.push([g.material, g.totalAreaMm2, g.sheetsRequired, g.wasteAreaMm2, g.efficiencyPct].map(escapeCsv).join(','));
    }
    lines.push(`TOTAL SHEETS REQUIRED,${sy.totalSheetsRequired}`);
  }

  fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
  return outPath;
}
