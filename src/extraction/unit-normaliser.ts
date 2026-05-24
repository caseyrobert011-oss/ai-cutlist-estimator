import type { CutList, Part } from '../types/cutlist.js';

const MM_PER_INCH = 25.4;

function toMm(value: number, units: 'mm' | 'inch'): number {
  return units === 'inch' ? Math.round(value * MM_PER_INCH * 100) / 100 : value;
}

function normaliseSizeString(size: string, units: 'mm' | 'inch'): string {
  if (units === 'mm') return size;
  // Replace decimal inch dimensions with mm equivalents in the size string
  return size.replace(/(\d+(?:\.\d+)?)/g, (_, n) =>
    (parseFloat(n) * MM_PER_INCH).toFixed(1)
  );
}

export function normaliseToMm(cutList: CutList): CutList {
  if (cutList.units === 'mm') return cutList;

  const normalisedParts: Part[] = cutList.parts.map((part) => ({
    ...part,
    length: toMm(part.length, 'inch'),
    size: normaliseSizeString(part.size, 'inch'),
  }));

  return {
    ...cutList,
    units: 'mm',
    parts: normalisedParts,
  };
}

export function validatePartLengths(parts: Part[]): { valid: Part[]; rejected: Part[] } {
  const valid: Part[] = [];
  const rejected: Part[] = [];

  for (const part of parts) {
    if (part.length >= 1 && part.length <= 30000) {
      valid.push(part);
    } else {
      rejected.push(part);
    }
  }

  return { valid, rejected };
}
