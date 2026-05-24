export type Units = 'mm' | 'inch';

export interface Part {
  partNo: string;
  description: string;
  material: string;
  profile: string;
  size: string;
  length: number;
  qty: number;
  operations: string[];
  notes: string | null;
}

export interface CutList {
  projectName: string | null;
  drawingRef: string | null;
  revision: string | null;
  scale: string | null;
  material: string;
  finish: string | null;
  tolerance: string | null;
  units: Units;
  welds: string | null;
  parts: Part[];
  generalNotes: string[];
  confidence: number;
}

export interface NestingBar {
  barIndex: number;
  cuts: Array<{ partNo: string; length: number; position: number }>;
  usedLength: number;
  wasteLength: number;
}

export interface NestingGroup {
  material: string;
  profile: string;
  size: string;
  stockLength: number;
  kerfWidth: number;
  barsRequired: number;
  layout: NestingBar[];
  wasteMm: number;
  efficiencyPct: number;
}

export interface ExtractionResult {
  sourceFile: string;
  pages: number;
  cutList: CutList;
  nesting: NestingGroup[];
  sheetYield: SheetYield;
  flaggedForReview: boolean;
  reviewReason?: string;
  extractedAt: string;
}

export interface SheetYieldGroup {
  material: string;
  partCount: number;
  totalAreaMm2: number;
  sheetsRequired: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  wasteAreaMm2: number;
  efficiencyPct: number;
}

export interface SheetYield {
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetWidthFt: number;
  sheetHeightFt: number;
  efficiency: number;
  groups: SheetYieldGroup[];
  totalSheetsRequired: number;
}

export interface BatchResult {
  processed: number;
  failed: number;
  results: ExtractionResult[];
  errors: Array<{ file: string; error: string }>;
}
