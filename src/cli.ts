#!/usr/bin/env node
import { Command } from 'commander';
import * as glob from 'fs';
import * as path from 'path';
import { processFile, processBatch, validateExistingJson } from './pipeline';
import { logger } from './utils/logger';

// Load .env if present
try {
  const envPath = path.join(process.cwd(), '.env');
  if (glob.existsSync(envPath)) {
    const lines = glob.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in process.env)) process.env[key] = value;
    }
  }
} catch {
  // No .env file — that's fine
}

function expandGlob(pattern: string): string[] {
  // Simple glob expansion: support * wildcard in basename
  const dir = path.dirname(pattern);
  const base = path.basename(pattern);
  if (!base.includes('*')) {
    return glob.existsSync(pattern) ? [pattern] : [];
  }
  const regex = new RegExp('^' + base.replace('.', '\\.').replace('*', '.*') + '$');
  return glob
    .readdirSync(dir)
    .filter((f) => regex.test(f))
    .map((f) => path.join(dir, f));
}

function parseFormats(value: string): Array<'json' | 'csv' | 'pdf'> {
  return value.split(',').map((f) => f.trim() as 'json' | 'csv' | 'pdf');
}

const program = new Command();

program
  .name('fabricator')
  .description('AI-powered engineering drawing to cut list pipeline')
  .version('1.0.0');

program
  .command('extract <files...>')
  .description('Extract cut list from one or more drawings')
  .option('--stock <mm>', 'Stock length in mm', '6000')
  .option('--kerf <mm>', 'Kerf width in mm', '3')
  .option('--format <formats>', 'Output formats: json,csv,pdf', 'json,csv,pdf')
  .option('--output <dir>', 'Output directory', './output')
  .action(async (files: string[], opts) => {
    const allFiles: string[] = files.flatMap(expandGlob);
    if (allFiles.length === 0) {
      logger.error('No matching files found');
      process.exit(1);
    }

    const options = {
      stockLength: parseInt(opts.stock),
      kerfWidth: parseInt(opts.kerf),
      formats: parseFormats(opts.format),
      outputDir: opts.output,
    };

    if (allFiles.length === 1) {
      try {
        const result = await processFile(allFiles[0], options);
        console.log(`\n✓ Extraction complete`);
        console.log(`  Parts: ${result.cutList.parts.length}`);
        console.log(`  Confidence: ${Math.round(result.cutList.confidence * 100)}%`);
        if (result.flaggedForReview) console.log(`  ⚠ FLAGGED FOR REVIEW: ${result.reviewReason}`);
        const sy = result.sheetYield;
        if (sy.totalSheetsRequired > 0) {
          console.log(`  Sheets (${sy.sheetWidthFt}×${sy.sheetHeightFt} ft): ${sy.totalSheetsRequired} required`);
          for (const g of sy.groups) {
            console.log(`    ${g.material}: ${g.sheetsRequired} sheet(s) — ${g.efficiencyPct}% efficiency`);
          }
        }
        console.log(`  Output: ${options.outputDir}`);
      } catch (err) {
        logger.error({ err }, 'Extraction failed');
        process.exit(1);
      }
    } else {
      const { results, errors } = await processBatch(allFiles, options);
      console.log(`\n✓ Batch complete: ${results.length} processed, ${errors.length} failed`);
      if (errors.length > 0) {
        for (const e of errors) console.error(`  ✗ ${e.file}: ${e.error}`);
      }
    }
  });

program
  .command('batch <folder>')
  .description('Process all supported drawings in a folder')
  .option('--stock <mm>', 'Stock length in mm', '6000')
  .option('--kerf <mm>', 'Kerf width in mm', '3')
  .option('--format <formats>', 'Output formats: json,csv,pdf', 'json,csv,pdf')
  .option('--output <dir>', 'Output directory', './output')
  .action(async (folder: string, opts) => {
    const EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.tiff', '.tif', '.webp'];
    const files = glob
      .readdirSync(folder)
      .filter((f) => EXTENSIONS.includes(path.extname(f).toLowerCase()))
      .map((f) => path.join(folder, f));

    if (files.length === 0) {
      logger.error({ folder }, 'No supported drawings found in folder');
      process.exit(1);
    }

    logger.info({ folder, count: files.length }, 'Starting batch');

    const options = {
      stockLength: parseInt(opts.stock),
      kerfWidth: parseInt(opts.kerf),
      formats: parseFormats(opts.format),
      outputDir: opts.output,
    };

    const { results, errors } = await processBatch(files, options);
    console.log(`\n✓ Batch complete: ${results.length} processed, ${errors.length} failed`);
    if (errors.length > 0) {
      for (const e of errors) console.error(`  ✗ ${path.basename(e.file)}: ${e.error}`);
    }
  });

program
  .command('validate <files...>')
  .description('Re-validate existing JSON extraction files')
  .action(async (files: string[]) => {
    const allFiles = files.flatMap(expandGlob);
    let passed = 0;
    let failed = 0;

    for (const f of allFiles) {
      try {
        await validateExistingJson(f);
        console.log(`✓ ${path.basename(f)}`);
        passed++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`✗ ${path.basename(f)}: ${msg}`);
        failed++;
      }
    }

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  });

program.parse();
