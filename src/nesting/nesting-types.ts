export interface CutRequest {
  partNo: string;
  length: number;
  qty: number;
}

export interface PlacedCut {
  partNo: string;
  length: number;
  position: number;
}

export interface Bar {
  cuts: PlacedCut[];
  usedLength: number;
  remainingLength: number;
}

export interface NestingInput {
  material: string;
  profile: string;
  size: string;
  cuts: CutRequest[];
  stockLength: number;
  kerfWidth: number;
}

export interface NestingOutput {
  material: string;
  profile: string;
  size: string;
  stockLength: number;
  kerfWidth: number;
  barsRequired: number;
  layout: Array<{
    barIndex: number;
    cuts: PlacedCut[];
    usedLength: number;
    wasteLength: number;
  }>;
  wasteMm: number;
  efficiencyPct: number;
}
