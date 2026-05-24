import { z } from 'zod';
import type { CutList } from '../types/cutlist.js';

const PartSchema = z.object({
  partNo: z.string().min(1),
  description: z.string(),
  material: z.string(),
  profile: z.string(),
  size: z.string(),
  length: z.number().min(1).max(30000),
  qty: z.number().int().min(1),
  operations: z.array(z.string()).default([]),
  notes: z.string().nullable().default(null),
});

export const CutListSchema = z.object({
  projectName: z.string().nullable().default(null),
  drawingRef: z.string().nullable().default(null),
  revision: z.string().nullable().default(null),
  scale: z.string().nullable().default(null),
  material: z.string(),
  finish: z.string().nullable().default(null),
  tolerance: z.string().nullable().default(null),
  units: z.enum(['mm', 'inch']),
  welds: z.string().nullable().default(null),
  parts: z.array(PartSchema).min(1),
  generalNotes: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
});

export type ValidatedCutList = z.infer<typeof CutListSchema>;

export function validateCutList(raw: unknown): CutList {
  return CutListSchema.parse(raw) as CutList;
}

export function safeValidateCutList(raw: unknown): { success: true; data: CutList } | { success: false; error: string } {
  const result = CutListSchema.safeParse(raw);
  if (result.success) return { success: true, data: result.data as CutList };
  return { success: false, error: result.error.message };
}
