import type { Part } from '../types/cutlist';
import type { SheetYield, SheetYieldGroup } from '../types/cutlist';

// Profiles that represent 2D sheet goods rather than linear stock
const SHEET_PROFILES = new Set([
  'plate', 'sheet', 'plywood', 'panel', 'board', 'mdf', 'osb',
  'flat plate', 'sheet goods', 'ply', 'timber board', 'hardboard',
  'particleboard', 'chipboard', 'ldf', 'hdf',
]);

function isSheetProfile(profile: string): boolean {
  return SHEET_PROFILES.has(profile.toLowerCase().trim());
}

// Parse the two largest dimensions from a size string like "500×300", "500×300×18", "500x300x18"
function parseSheetDimensions(size: string): { width: number; height: number } | null {
  const matches = size.match(/(\d+(?:\.\d+)?)/g);
  if (!matches || matches.length < 2) return null;

  const dims = matches.map(Number).sort((a, b) => b - a);
  return { width: dims[0], height: dims[1] };
}

// 4 ft × 6 ft sheet in mm
const DEFAULT_SHEET_WIDTH_MM = 4 * 304.8;   // 1219.2 mm
const DEFAULT_SHEET_HEIGHT_MM = 6 * 304.8;  // 1828.8 mm
const DEFAULT_EFFICIENCY = 0.75;            // 75% — typical for hand/CNC cutting

export interface SheetYieldOptions {
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  efficiency?: number;
}

export function calculateSheetYield(
  parts: Part[],
  options: SheetYieldOptions = {}
): SheetYield {
  const {
    sheetWidthMm = DEFAULT_SHEET_WIDTH_MM,
    sheetHeightMm = DEFAULT_SHEET_HEIGHT_MM,
    efficiency = DEFAULT_EFFICIENCY,
  } = options;

  const sheetAreaMm2 = sheetWidthMm * sheetHeightMm;
  const usableAreaMm2 = sheetAreaMm2 * efficiency;

  // Group sheet parts by material
  const groups = new Map<string, { parts: Part[]; totalAreaMm2: number }>();

  for (const part of parts) {
    if (!isSheetProfile(part.profile)) continue;

    const dims = parseSheetDimensions(part.size);
    if (!dims) continue;

    const partAreaMm2 = dims.width * dims.height * part.qty;
    const key = part.material;

    if (!groups.has(key)) {
      groups.set(key, { parts: [], totalAreaMm2: 0 });
    }
    const group = groups.get(key)!;
    group.parts.push(part);
    group.totalAreaMm2 += partAreaMm2;
  }

  const yieldGroups: SheetYieldGroup[] = Array.from(groups.entries()).map(([material, group]) => {
    const sheetsRequired = Math.ceil(group.totalAreaMm2 / usableAreaMm2);
    const totalSheetAreaMm2 = sheetsRequired * sheetAreaMm2;
    const wasteAreaMm2 = totalSheetAreaMm2 - group.totalAreaMm2;
    const efficiencyPct = Math.round((group.totalAreaMm2 / totalSheetAreaMm2) * 10000) / 100;

    return {
      material,
      partCount: group.parts.length,
      totalAreaMm2: Math.round(group.totalAreaMm2),
      sheetsRequired,
      sheetWidthMm,
      sheetHeightMm,
      wasteAreaMm2: Math.round(wasteAreaMm2),
      efficiencyPct,
    };
  });

  const totalSheetsRequired = yieldGroups.reduce((sum, g) => sum + g.sheetsRequired, 0);

  return {
    sheetWidthMm,
    sheetHeightMm,
    sheetWidthFt: Math.round((sheetWidthMm / 304.8) * 100) / 100,
    sheetHeightFt: Math.round((sheetHeightMm / 304.8) * 100) / 100,
    efficiency,
    groups: yieldGroups,
    totalSheetsRequired,
  };
}
