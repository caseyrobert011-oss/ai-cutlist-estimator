import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';
import type { ExtractionResult } from '../types/cutlist';
import type { NestingOutput } from '../nesting/nesting-types';

const COLORS = {
  primary: '#1a1a2e',
  accent: '#4a90d9',
  lightGray: '#f5f5f5',
  midGray: '#cccccc',
  text: '#333333',
  white: '#ffffff',
  waste: '#e8e8e8',
  cut: '#4a90d9',
};

function drawTableRow(
  doc: PDFKit.PDFDocument,
  y: number,
  cols: string[],
  widths: number[],
  x: number,
  isHeader: boolean
): number {
  const rowHeight = 20;
  const fontSize = isHeader ? 8 : 7;

  if (isHeader) {
    doc.rect(x, y, widths.reduce((a, b) => a + b, 0), rowHeight).fill(COLORS.accent);
    doc.fillColor(COLORS.white);
  } else {
    doc.fillColor(COLORS.text);
  }

  doc.fontSize(fontSize).font(isHeader ? 'Helvetica-Bold' : 'Helvetica');

  let cx = x;
  for (let i = 0; i < cols.length; i++) {
    doc.text(cols[i], cx + 3, y + 6, { width: widths[i] - 6, lineBreak: false });
    cx += widths[i];
  }

  // Cell borders
  doc.strokeColor(COLORS.midGray).lineWidth(0.5);
  cx = x;
  for (const w of widths) {
    doc.rect(cx, y, w, rowHeight).stroke();
    cx += w;
  }

  return y + rowHeight;
}

function drawNestingBar(
  doc: PDFKit.PDFDocument,
  nesting: NestingOutput,
  startY: number
): number {
  const margin = 50;
  const pageWidth = 595 - margin * 2;
  const barHeight = 24;
  const barSpacing = 8;
  const labelWidth = 60;
  const chartWidth = pageWidth - labelWidth;

  doc
    .fontSize(9)
    .font('Helvetica-Bold')
    .fillColor(COLORS.primary)
    .text(
      `${nesting.material} · ${nesting.profile} · ${nesting.size} — ${nesting.barsRequired} bar(s) · ${nesting.efficiencyPct}% efficiency`,
      margin,
      startY
    );

  let y = startY + 16;

  for (const bar of nesting.layout) {
    const scale = chartWidth / nesting.stockLength;

    // Bar background
    doc.rect(margin + labelWidth, y, chartWidth, barHeight).fill(COLORS.waste);

    // Cuts
    for (const cut of bar.cuts) {
      const x = margin + labelWidth + cut.position * scale;
      const w = Math.max(cut.length * scale - 1, 1);
      doc.rect(x, y, w, barHeight).fill(COLORS.cut);
      if (w > 20) {
        doc
          .fontSize(6)
          .fillColor(COLORS.white)
          .text(cut.partNo, x + 2, y + 8, { width: w - 4, lineBreak: false });
      }
    }

    // Bar label
    doc
      .fontSize(7)
      .fillColor(COLORS.text)
      .font('Helvetica')
      .text(`Bar ${bar.barIndex}`, margin, y + 8, { width: labelWidth - 4, align: 'right' });

    // Waste label
    doc
      .fontSize(6)
      .fillColor(COLORS.text)
      .text(`${bar.wasteLength}mm waste`, margin + labelWidth + chartWidth - 50, y + 8, {
        width: 50,
        align: 'right',
      });

    doc.strokeColor(COLORS.midGray).lineWidth(0.5).rect(margin + labelWidth, y, chartWidth, barHeight).stroke();

    y += barHeight + barSpacing;
  }

  return y + 10;
}

export function writePdfReport(result: ExtractionResult, outputDir: string): string {
  fs.mkdirSync(outputDir, { recursive: true });
  const baseName =
    result.cutList.drawingRef ??
    path.basename(result.sourceFile, path.extname(result.sourceFile));
  const outPath = path.join(outputDir, `${baseName}.pdf`);

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const stream = fs.createWriteStream(outPath);
  doc.pipe(stream);

  const cl = result.cutList;
  const margin = 50;
  const pageWidth = 595;

  // ── Cover / Title Block ──────────────────────────────────────────────────
  doc.rect(0, 0, pageWidth, 120).fill(COLORS.primary);

  doc
    .fontSize(22)
    .font('Helvetica-Bold')
    .fillColor(COLORS.white)
    .text('FABRICATION CUT LIST', margin, 30);

  doc.fontSize(11).font('Helvetica').fillColor(COLORS.accent).text('AI-Assisted Drawing Extraction', margin, 58);

  // Title block metadata
  const meta = [
    ['Project', cl.projectName ?? '—'],
    ['Drawing Ref', cl.drawingRef ?? '—'],
    ['Revision', cl.revision ?? '—'],
    ['Material', cl.material],
    ['Scale', cl.scale ?? '—'],
    ['Extracted', result.extractedAt.split('T')[0]],
  ];

  doc.fontSize(8).fillColor(COLORS.text);
  let mx = margin;
  for (const [label, value] of meta) {
    doc
      .font('Helvetica-Bold')
      .fillColor(COLORS.white)
      .text(`${label}: `, mx, 80, { continued: true })
      .font('Helvetica')
      .fillColor(COLORS.accent)
      .text(value, { continued: false });
    mx += (pageWidth - margin * 2) / meta.length;
    if (mx + 60 > pageWidth - margin) break;
  }

  // Confidence badge
  const confColor = cl.confidence >= 0.7 ? '#27ae60' : '#e74c3c';
  doc
    .fontSize(9)
    .font('Helvetica-Bold')
    .fillColor(confColor)
    .text(`Confidence: ${Math.round(cl.confidence * 100)}%`, pageWidth - margin - 100, 85, {
      align: 'right',
      width: 100,
    });

  if (result.flaggedForReview) {
    doc
      .fontSize(8)
      .fillColor('#e74c3c')
      .text('⚠ FLAGGED FOR HUMAN REVIEW', margin, 100);
  }

  // ── Cut List Table ───────────────────────────────────────────────────────
  let y = 140;
  doc
    .fontSize(12)
    .font('Helvetica-Bold')
    .fillColor(COLORS.primary)
    .text('CUT LIST', margin, y);
  y += 20;

  const colWidths = [35, 100, 70, 50, 60, 40, 25, 45, 70];
  const headers = ['Part No', 'Description', 'Material', 'Profile', 'Size', 'Length', 'Qty', 'Total mm', 'Operations'];

  y = drawTableRow(doc, y, headers, colWidths, margin, true);

  for (let i = 0; i < cl.parts.length; i++) {
    if (y > 750) {
      doc.addPage();
      y = margin;
      y = drawTableRow(doc, y, headers, colWidths, margin, true);
    }

    const p = cl.parts[i];
    // Alternate row shading
    if (i % 2 === 0) {
      doc.rect(margin, y, colWidths.reduce((a, b) => a + b, 0), 20).fill(COLORS.lightGray);
    }

    y = drawTableRow(
      doc,
      y,
      [
        p.partNo,
        p.description,
        p.material,
        p.profile,
        p.size,
        String(p.length),
        String(p.qty),
        String(p.length * p.qty),
        p.operations.join(', '),
      ],
      colWidths,
      margin,
      false
    );
  }

  // General notes
  if (cl.generalNotes.length > 0) {
    y += 15;
    doc.fontSize(10).font('Helvetica-Bold').fillColor(COLORS.primary).text('GENERAL NOTES', margin, y);
    y += 14;
    for (const note of cl.generalNotes) {
      doc.fontSize(8).font('Helvetica').fillColor(COLORS.text).text(`• ${note}`, margin, y);
      y += 12;
    }
  }

  // ── Nesting Diagrams ─────────────────────────────────────────────────────
  if (result.nesting.length > 0) {
    doc.addPage();
    y = margin;
    doc
      .fontSize(14)
      .font('Helvetica-Bold')
      .fillColor(COLORS.primary)
      .text('NESTING PLAN', margin, y);
    y += 10;
    doc
      .fontSize(8)
      .font('Helvetica')
      .fillColor(COLORS.text)
      .text('Blue = cut length   Grey = waste', margin, y + 4);
    y += 24;

    for (const nest of result.nesting) {
      if (y > 700) {
        doc.addPage();
        y = margin;
      }
      y = drawNestingBar(doc, nest, y);
    }
  }

  doc.end();

  return new Promise<string>((resolve, reject) => {
    stream.on('finish', () => resolve(outPath));
    stream.on('error', reject);
  }) as unknown as string;
}

// Async version for use in pipeline
export async function writePdfReportAsync(result: ExtractionResult, outputDir: string): Promise<string> {
  fs.mkdirSync(outputDir, { recursive: true });
  const baseName =
    result.cutList.drawingRef ??
    path.basename(result.sourceFile, path.extname(result.sourceFile));
  const outPath = path.join(outputDir, `${baseName}.pdf`);

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const stream = fs.createWriteStream(outPath);
  doc.pipe(stream);

  const cl = result.cutList;
  const pageWidth = 595;
  const margin = 50;

  // ── Cover / Title Block ──────────────────────────────────────────────────
  doc.rect(0, 0, pageWidth, 120).fill(COLORS.primary);
  doc.fontSize(22).font('Helvetica-Bold').fillColor(COLORS.white).text('FABRICATION CUT LIST', margin, 30);
  doc.fontSize(11).font('Helvetica').fillColor(COLORS.accent).text('AI-Assisted Drawing Extraction', margin, 58);

  doc.fontSize(8).fillColor(COLORS.white).font('Helvetica-Bold')
    .text(`Project: `, margin, 80, { continued: true }).font('Helvetica').fillColor(COLORS.accent).text(cl.projectName ?? '—', { continued: true })
    .fillColor(COLORS.white).font('Helvetica-Bold').text(`   Ref: `, { continued: true }).font('Helvetica').fillColor(COLORS.accent).text(cl.drawingRef ?? '—', { continued: true })
    .fillColor(COLORS.white).font('Helvetica-Bold').text(`   Rev: `, { continued: true }).font('Helvetica').fillColor(COLORS.accent).text(cl.revision ?? '—', { continued: true })
    .fillColor(COLORS.white).font('Helvetica-Bold').text(`   Material: `, { continued: true }).font('Helvetica').fillColor(COLORS.accent).text(cl.material);

  const confColor = cl.confidence >= 0.7 ? '#27ae60' : '#e74c3c';
  doc.fontSize(9).font('Helvetica-Bold').fillColor(confColor)
    .text(`Confidence: ${Math.round(cl.confidence * 100)}%`, pageWidth - margin - 120, 82, { align: 'right', width: 120 });

  if (result.flaggedForReview) {
    doc.fontSize(8).fillColor('#e74c3c').text('⚠ FLAGGED FOR HUMAN REVIEW', margin, 100);
  }

  // ── Cut List Table ───────────────────────────────────────────────────────
  let y = 140;
  doc.fontSize(12).font('Helvetica-Bold').fillColor(COLORS.primary).text('CUT LIST', margin, y);
  y += 20;

  const colWidths = [35, 100, 70, 50, 60, 40, 25, 45, 70];
  const headers = ['Part No', 'Description', 'Material', 'Profile', 'Size', 'Length', 'Qty', 'Total mm', 'Operations'];
  y = drawTableRow(doc, y, headers, colWidths, margin, true);

  for (let i = 0; i < cl.parts.length; i++) {
    if (y > 750) {
      doc.addPage();
      y = margin;
      y = drawTableRow(doc, y, headers, colWidths, margin, true);
    }
    const p = cl.parts[i];
    if (i % 2 === 0) {
      doc.rect(margin, y, colWidths.reduce((a, b) => a + b, 0), 20).fill(COLORS.lightGray);
    }
    y = drawTableRow(doc, y, [
      p.partNo, p.description, p.material, p.profile, p.size,
      String(p.length), String(p.qty), String(p.length * p.qty), p.operations.join(', '),
    ], colWidths, margin, false);
  }

  if (cl.generalNotes.length > 0) {
    y += 15;
    doc.fontSize(10).font('Helvetica-Bold').fillColor(COLORS.primary).text('GENERAL NOTES', margin, y);
    y += 14;
    for (const note of cl.generalNotes) {
      doc.fontSize(8).font('Helvetica').fillColor(COLORS.text).text(`• ${note}`, margin, y);
      y += 12;
    }
  }

  // ── Sheet Yield ──────────────────────────────────────────────────────────
  const sy = result.sheetYield;
  if (sy.groups.length > 0) {
    if (y > 650) { doc.addPage(); y = margin; } else { y += 20; }

    doc.fontSize(12).font('Helvetica-Bold').fillColor(COLORS.primary).text('SHEET YIELD', margin, y);
    y += 8;
    doc.fontSize(8).font('Helvetica').fillColor(COLORS.text)
      .text(`Sheet size: ${sy.sheetWidthFt} ft × ${sy.sheetHeightFt} ft   Cutting efficiency: ${Math.round(sy.efficiency * 100)}%`, margin, y);
    y += 16;

    const sheetColWidths = [150, 80, 70, 80, 70];
    const sheetHeaders = ['Material', 'Area (mm²)', 'Sheets Req.', 'Waste (mm²)', 'Efficiency'];
    y = drawTableRow(doc, y, sheetHeaders, sheetColWidths, margin, true);

    for (let i = 0; i < sy.groups.length; i++) {
      const g = sy.groups[i];
      if (i % 2 === 0) {
        doc.rect(margin, y, sheetColWidths.reduce((a, b) => a + b, 0), 20).fill(COLORS.lightGray);
      }
      y = drawTableRow(doc, y, [
        g.material,
        g.totalAreaMm2.toLocaleString(),
        String(g.sheetsRequired),
        g.wasteAreaMm2.toLocaleString(),
        `${g.efficiencyPct}%`,
      ], sheetColWidths, margin, false);
    }

    // Total row
    doc.rect(margin, y, sheetColWidths.reduce((a, b) => a + b, 0), 20).fill(COLORS.primary);
    doc.fontSize(8).font('Helvetica-Bold').fillColor(COLORS.white)
      .text('TOTAL', margin + 3, y + 6)
      .text(String(sy.totalSheetsRequired), margin + sheetColWidths[0] + sheetColWidths[1] + 3, y + 6);
    y += 20;
  }

  // ── Nesting Diagrams ─────────────────────────────────────────────────────
  if (result.nesting.length > 0) {
    doc.addPage();
    y = margin;
    doc.fontSize(14).font('Helvetica-Bold').fillColor(COLORS.primary).text('NESTING PLAN', margin, y);
    y += 10;
    doc.fontSize(8).font('Helvetica').fillColor(COLORS.text).text('Blue = cut length   Grey = waste', margin, y + 4);
    y += 24;
    for (const nest of result.nesting) {
      if (y > 700) { doc.addPage(); y = margin; }
      y = drawNestingBar(doc, nest, y);
    }
  }

  return new Promise<string>((resolve, reject) => {
    stream.on('finish', () => resolve(outPath));
    stream.on('error', reject);
    doc.end();
  });
}
