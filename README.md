# AI Cut List Estimator

AI-powered pipeline that ingests engineering drawings (PDF, PNG, JPG, TIFF, WebP)
and outputs structured material cut lists with dimensions, quantities, material profiles,
and bar-nesting data. Uses Claude Sonnet vision for all AI extraction.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and fill in environment variables
cp .env.example .env
# → Set ANTHROPIC_API_KEY at minimum

# 3. Extract a single drawing
npm run extract -- drawing.pdf

# 4. Or use the CLI directly after building
npm run build
./dist/cli.js extract drawing.pdf --stock 6000 --kerf 3 --format json,csv,pdf
```

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | **Yes** | — | Anthropic API key |
| `REDIS_URL` | No | — | Redis URL for job queue (REST API only) |
| `STOCK_LENGTH_MM` | No | `6000` | Default bar stock length in mm |
| `KERF_MM` | No | `3` | Default saw kerf width in mm |
| `PORT` | No | `3000` | REST API port |
| `LOG_LEVEL` | No | `info` | Pino log level |

## CLI Usage

```bash
# Extract cut list from a single file
fabricator extract drawing.pdf

# Process multiple files with options
fabricator extract ./drawings/*.pdf --stock 6000 --kerf 3 --format json,csv,pdf

# Process an entire folder (concurrency: 3)
fabricator batch ./drawings/

# Re-validate existing JSON extractions
fabricator validate ./output/*.json
```

### Options

| Flag | Default | Description |
|---|---|---|
| `--stock <mm>` | `6000` | Stock bar length in mm |
| `--kerf <mm>` | `3` | Saw kerf width in mm |
| `--format <list>` | `json,csv,pdf` | Comma-separated output formats |
| `--output <dir>` | `./output` | Output directory |

## REST API

Start the server:

```bash
# Development (hot reload)
npm run api:dev

# Production
npm run build && npm run api:start
```

### Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/extract` | Upload a drawing, returns `{ jobId }` |
| `GET` | `/api/jobs/:id` | Poll job status |
| `GET` | `/api/jobs/:id/cutlist` | Fetch JSON result |
| `GET` | `/api/jobs/:id/csv` | Download CSV cut list |
| `GET` | `/api/jobs/:id/pdf` | Download PDF report |
| `GET` | `/health` | Health check |

### Example API Call

```bash
# Upload a drawing
curl -X POST http://localhost:3000/api/extract \
  -F "drawing=@drawing.pdf" \
  -F "stock=6000" \
  -F "kerf=3"
# → { "jobId": "abc-123", "status": "pending" }

# Poll status
curl http://localhost:3000/api/jobs/abc-123
# → { "jobId": "abc-123", "status": "done" }

# Get results
curl http://localhost:3000/api/jobs/abc-123/cutlist | jq '.cutList.parts'
curl http://localhost:3000/api/jobs/abc-123/csv -o cutlist.csv
curl http://localhost:3000/api/jobs/abc-123/pdf -o report.pdf
```

## Output Formats

### JSON (`output/<drawingRef>.json`)

Full structured extraction with nesting plan:

```json
{
  "sourceFile": "drawing.pdf",
  "pages": 2,
  "cutList": {
    "projectName": "Steel Frame Assembly",
    "drawingRef": "DWG-001",
    "revision": "A",
    "material": "Mild Steel",
    "units": "mm",
    "confidence": 0.92,
    "parts": [
      {
        "partNo": "P01",
        "description": "Main Column",
        "material": "Mild Steel",
        "profile": "RHS",
        "size": "100×50×3",
        "length": 2400,
        "qty": 4,
        "operations": ["cut", "drill", "weld"],
        "notes": null
      }
    ]
  },
  "nesting": [
    {
      "material": "Mild Steel",
      "profile": "RHS",
      "size": "100×50×3",
      "barsRequired": 2,
      "efficiencyPct": 87.5,
      "wasteMm": 750
    }
  ],
  "flaggedForReview": false
}
```

### CSV (`output/<drawingRef>.csv`)

Flat table importable into Excel or Google Sheets:

```
partNo,description,material,profile,size,length,qty,totalLength,operations
P01,Main Column,Mild Steel,RHS,100×50×3,2400,4,9600,"cut; drill; weld"
```

### PDF Report (`output/<drawingRef>.pdf`)

Three-section report:
1. **Title block** — project metadata, confidence score, review flag
2. **Cut list table** — all parts with alternating row shading
3. **Nesting plan** — visual bar charts showing cut positions per stock bar

## Architecture

```
src/
  cli.ts                   # Commander CLI entry point
  pipeline.ts              # Orchestrates ingestion → extraction → output
  api/
    server.ts              # Express server
    routes/extract.ts      # REST endpoints + BullMQ job queue
    middleware/upload.ts   # Multer file upload
  ingestion/
    pdf-to-images.ts       # pdf2pic: PDF → PNG at 300 DPI
    image-resize.ts        # sharp: auto-resize images > 5MB
    file-validator.ts      # Format + size validation
  extraction/
    claude-client.ts       # Anthropic SDK with retry + JSON recovery
    prompt-builder.ts      # System prompt and user message builders
    response-validator.ts  # Zod schema validation
    unit-normaliser.ts     # Inch → mm conversion + length sanity checks
  nesting/
    ffd-engine.ts          # First-Fit Decreasing bar nesting algorithm
    nesting-types.ts       # Nesting TypeScript types
  output/
    json-writer.ts         # JSON file output
    csv-writer.ts          # CSV file output
    pdf-report.ts          # PDFKit report with cover page + nesting diagrams
  types/
    cutlist.ts             # Shared TypeScript interfaces
  utils/
    logger.ts              # Pino structured logging
    retry.ts               # Exponential backoff wrapper
```

## Nesting Algorithm

The First-Fit Decreasing (FFD) algorithm groups parts by `material + profile + size`,
sorts cuts longest-first, then greedily places each cut into the first bar with enough
remaining capacity (accounting for kerf width between cuts).

Parts across groups are nested independently. Efficiency and waste figures are reported
per group.

## Cost Estimate

Using `claude-sonnet-4-20250514`:

| Drawing Size | Input Tokens | Output Tokens | Estimated Cost |
|---|---|---|---|
| Simple A4 | ~1,500 | ~300 | ~$0.002 |
| Complex A3 | ~2,500 | ~600 | ~$0.006 |
| 100-drawing project | — | — | ~$0.50–1.50 |

## Confidence Scoring

Claude returns a `confidence` value (0.0–1.0):

- **≥ 0.70** — accepted automatically
- **< 0.70** — flagged for human review (extraction still proceeds, clearly marked)
- **< 0.50** — Claude will auto-retry with an explicit JSON recovery prompt

## Supported Input Formats

| Format | Notes |
|---|---|
| PDF | Multi-page; each page rasterised to PNG at 300 DPI |
| PNG | Passed directly; auto-resized if > 5MB |
| JPG / JPEG | Auto-resized if > 5MB |
| TIFF | Auto-resized if > 5MB |
| WebP | Auto-resized if > 5MB |

## Prerequisites

- Node.js ≥ 18
- GraphicsMagick (`gm`) — required by `pdf2pic` for PDF rasterisation
  - macOS: `brew install graphicsmagick`
  - Ubuntu: `apt-get install graphicsmagick`
- Redis — optional, required only for REST API job queue
