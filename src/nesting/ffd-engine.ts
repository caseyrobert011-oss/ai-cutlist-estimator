import type { Part } from '../types/cutlist.js';
import type { NestingInput, NestingOutput, Bar, PlacedCut } from './nesting-types.js';

function runFFD(input: NestingInput): NestingOutput {
  const { material, profile, size, cuts, stockLength, kerfWidth } = input;

  // Expand cuts by quantity, sort descending (FFD)
  const expanded: Array<{ partNo: string; length: number }> = [];
  for (const cut of cuts) {
    for (let i = 0; i < cut.qty; i++) {
      expanded.push({ partNo: cut.partNo, length: cut.length });
    }
  }
  expanded.sort((a, b) => b.length - a.length);

  const bars: Bar[] = [];

  for (const item of expanded) {
    // Effective length needed = item length + kerf (except first cut on bar needs no leading kerf)
    let placed = false;
    for (const bar of bars) {
      // If bar already has cuts, we need kerf before this cut
      const kerfNeeded = bar.cuts.length > 0 ? kerfWidth : 0;
      const needed = item.length + kerfNeeded;
      if (bar.remainingLength >= needed) {
        const position = bar.usedLength + kerfNeeded;
        bar.cuts.push({ partNo: item.partNo, length: item.length, position });
        bar.usedLength += needed;
        bar.remainingLength -= needed;
        placed = true;
        break;
      }
    }

    if (!placed) {
      const newBar: Bar = {
        cuts: [{ partNo: item.partNo, length: item.length, position: 0 }],
        usedLength: item.length,
        remainingLength: stockLength - item.length,
      };
      bars.push(newBar);
    }
  }

  const totalMaterial = bars.length * stockLength;
  const totalUsed = expanded.reduce((sum, c) => sum + c.length, 0);
  const wasteMm = totalMaterial - totalUsed - (expanded.length - bars.length) * kerfWidth;
  const efficiencyPct =
    totalMaterial > 0 ? Math.round((totalUsed / totalMaterial) * 10000) / 100 : 0;

  return {
    material,
    profile,
    size,
    stockLength,
    kerfWidth,
    barsRequired: bars.length,
    layout: bars.map((bar, i) => ({
      barIndex: i + 1,
      cuts: bar.cuts,
      usedLength: bar.usedLength,
      wasteLength: bar.remainingLength,
    })),
    wasteMm: Math.max(0, wasteMm),
    efficiencyPct,
  };
}

export function nestParts(
  parts: Part[],
  stockLength = 6000,
  kerfWidth = 3
): NestingOutput[] {
  // Group parts by material + profile + size
  const groups = new Map<string, NestingInput>();

  for (const part of parts) {
    const key = `${part.material}|${part.profile}|${part.size}`;
    if (!groups.has(key)) {
      groups.set(key, {
        material: part.material,
        profile: part.profile,
        size: part.size,
        cuts: [],
        stockLength,
        kerfWidth,
      });
    }
    groups.get(key)!.cuts.push({
      partNo: part.partNo,
      length: part.length,
      qty: part.qty,
    });
  }

  return Array.from(groups.values()).map(runFFD);
}
