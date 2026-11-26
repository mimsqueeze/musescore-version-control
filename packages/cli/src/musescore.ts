import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { extractHeaderTexts, parseMscx } from '@musescore-vcs/core';

const execFileAsync = promisify(execFile);

const CANDIDATE_PATHS = [
  process.env.MUSESCORE_BIN,
  'C:\\Program Files\\MuseScore 4\\bin\\MuseScore4.exe',
  'C:\\Program Files\\MuseScore 4\\bin\\MuseScore.exe',
  '/Applications/MuseScore 4.app/Contents/MacOS/mscore',
  '/usr/bin/mscore4',
  '/usr/bin/mscore',
  '/usr/bin/musescore4',
].filter(Boolean) as string[];

let cachedBinary: string | null | undefined;

export async function findMuseScoreBinary(): Promise<string | null> {
  if (cachedBinary !== undefined) return cachedBinary;

  for (const candidate of CANDIDATE_PATHS) {
    try {
      await fs.access(candidate);
      cachedBinary = candidate;
      return candidate;
    } catch {
      // Try next candidate
    }
  }

  cachedBinary = null;
  return null;
}

export interface StaffBand {
  top: number;
  bottom: number;
}

export interface MeasureBox {
  measureIndex: number;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Vertical [top, bottom] band of each staff inside this measure's system */
  staffBands: StaffBand[];
}

export interface RenderedPage {
  page: number;
  viewBox: { x: number; y: number; width: number; height: number };
  svg: string;
}

export interface HeaderTextBox {
  style: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderedScoreLayout {
  pages: RenderedPage[];
  measures: MeasureBox[];
  headerTexts: HeaderTextBox[];
}

const svgCache = new Map<string, string>();
const layoutCache = new Map<string, RenderedScoreLayout>();

/**
 * Renders a standalone .mscx score/excerpt to trimmed SVG using MuseScore Studio CLI.
 * Results are cached in memory by content hash so switching between conflicts is instant.
 */
export async function renderMscxToSvg(mscx: string): Promise<string> {
  const hash = createHash('sha256').update(mscx).digest('hex').slice(0, 16);
  const cached = svgCache.get(hash);
  if (cached) return cached;

  const binary = await findMuseScoreBinary();
  if (!binary) {
    throw new Error(
      'MuseScore 4 binary not found. Set MUSESCORE_BIN or install MuseScore Studio 4.'
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-render-'));
  const inPath = path.join(tmpDir, 'excerpt.mscx');
  const outBase = path.join(tmpDir, 'out.svg');

  try {
    await fs.writeFile(inPath, mscx, 'utf8');
    await execFileAsync(binary, ['-o', outBase, '-T', '8', inPath], {
      timeout: 30000,
      windowsHide: true,
    });

    const files = await fs.readdir(tmpDir);
    const svgFile =
      files.find((f) => f === 'out-1.svg') ??
      files.find((f) => f.endsWith('.svg'));

    if (!svgFile) {
      throw new Error('MuseScore CLI did not produce an SVG file.');
    }

    const svg = await fs.readFile(path.join(tmpDir, svgFile), 'utf8');
    svgCache.set(hash, svg);
    return svg;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function parseSvgViewBox(svg: string): { x: number; y: number; width: number; height: number } {
  const match = svg.match(/viewBox="([^"]+)"/);
  if (match) {
    const parts = match[1].trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
  }
  return { x: 0, y: 0, width: 10200, height: 13200 };
}

/**
 * Extracts horizontal StaffLines polylines from a MuseScore SVG page and clusters
 * every staff's lines into { top, bottom } vertical bands.
 */
function extractStaffBandsOnPage(svg: string): Array<{
  xMin: number;
  xMax: number;
  top: number;
  bottom: number;
}> {
  const lineRegex = /class="StaffLines"[^>]*points="([^"]+)"/g;
  const lines: Array<{ x1: number; x2: number; y: number }> = [];

  for (const match of svg.matchAll(lineRegex)) {
    const pts = match[1].trim().split(/\s+/);
    if (pts.length < 2) continue;
    const [x1, y1] = pts[0].split(',').map(Number);
    const [x2, y2] = pts[pts.length - 1].split(',').map(Number);
    if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Math.abs(y1 - y2) < 5) {
      lines.push({ x1: Math.min(x1, x2), x2: Math.max(x1, x2), y: y1 });
    }
  }

  if (lines.length === 0) return [];

  // Sort by y ascending and cluster lines separated by a small staff-line gap (< 160 SVG units)
  lines.sort((a, b) => a.y - b.y);

  const bands: Array<{ xMin: number; xMax: number; top: number; bottom: number }> = [];
  let group = [lines[0]];

  for (let i = 1; i < lines.length; i++) {
    const prev = group[group.length - 1];
    const curr = lines[i];
    // Standard MuseScore 4 staff line spacing is ~82.7 SVG units; inter-staff gaps are > 300 units
    if (curr.y - prev.y < 160 && Math.abs(curr.x1 - prev.x1) < 250) {
      group.push(curr);
    } else {
      bands.push({
        xMin: Math.min(...group.map((g) => g.x1)),
        xMax: Math.max(...group.map((g) => g.x2)),
        top: group[0].y,
        bottom: group[group.length - 1].y,
      });
      group = [curr];
    }
  }

  bands.push({
    xMin: Math.min(...group.map((g) => g.x1)),
    xMax: Math.max(...group.map((g) => g.x2)),
    top: group[0].y,
    bottom: group[group.length - 1].y,
  });

  return bands;
}

interface RawMposElement {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  page: number;
}

function parseMposElements(mposXml: string): RawMposElement[] {
  const results: RawMposElement[] = [];
  const regex =
    /<element\s+id="(\d+)"\s+x="([^"]+)"\s+y="([^"]+)"\s+sx="([^"]+)"\s+sy="([^"]+)"\s+page="(\d+)"/g;
  for (const m of mposXml.matchAll(regex)) {
    results.push({
      id: Number(m[1]),
      x: Number(m[2]),
      y: Number(m[3]),
      sx: Number(m[4]),
      sy: Number(m[5]),
      page: Number(m[6]),
    });
  }
  results.sort((a, b) => a.id - b.id);
  return results;
}

/**
 * Extracts bounding boxes of engraved <VBox><Text> elements (title, subtitle, composer, etc.)
 * from Page 1 SVG `<path class="Text" d="..."/>` paths located above the first musical system.
 */
function extractHeaderTextBoxes(
  mscx: string,
  page0Svg: string | undefined,
  firstSystemTopY: number
): HeaderTextBox[] {
  if (!page0Svg) return [];

  let headerStyles: string[] = [];
  try {
    headerStyles = extractHeaderTexts(parseMscx(mscx))
      .filter((h) => h.text.trim().length > 0)
      .map((h) => h.style);
  } catch {
    return [];
  }
  if (headerStyles.length === 0) return [];

  const pathBoxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
  const matches = page0Svg.matchAll(/<path[^>]*class="Text"[^>]*d="([^"]+)"/g);
  for (const m of matches) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of m[1].matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
      const px = Number(pt[1]);
      const py = Number(pt[2]);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    if (Number.isFinite(minX) && maxY < firstSystemTopY) {
      pathBoxes.push({ minX, maxX, minY, maxY });
    }
  }

  return headerStyles
    .slice(0, pathBoxes.length)
    .map((style, idx) => {
      const b = pathBoxes[idx];
      return {
        style,
        page: 0,
        x: b.minX,
        y: b.minY,
        width: b.maxX - b.minX,
        height: b.maxY - b.minY,
      };
    });
}

/**
 * Renders an entire .mscx score into multi-page SVGs PLUS exact per-measure and per-staff
 * bounding boxes using a single MuseScore Studio 4 batch job (`-j job.json` -> `.svg` + `.mpos`).
 */
export async function renderScoreWithLayout(mscx: string): Promise<RenderedScoreLayout> {
  const hash = createHash('sha256').update(mscx).digest('hex').slice(0, 16);
  const cached = layoutCache.get(hash);
  if (cached) return cached;

  const binary = await findMuseScoreBinary();
  if (!binary) {
    throw new Error(
      'MuseScore 4 binary not found. Set MUSESCORE_BIN or install MuseScore Studio 4.'
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-layout-'));
  const inPath = path.join(tmpDir, 'score.mscx');
  const svgOut = path.join(tmpDir, 'page.svg');
  const mposOut = path.join(tmpDir, 'pos.mpos');
  const jobPath = path.join(tmpDir, 'job.json');

  try {
    await fs.writeFile(inPath, mscx, 'utf8');
    await fs.writeFile(
      jobPath,
      JSON.stringify([{ in: inPath, out: [svgOut, mposOut] }]),
      'utf8'
    );

    await execFileAsync(binary, ['-j', jobPath], {
      timeout: 45000,
      windowsHide: true,
    });

    const files = await fs.readdir(tmpDir);
    const svgFiles = files
      .filter((f) => /^page-\d+\.svg$/i.test(f) || f.toLowerCase() === 'page.svg')
      .sort((a, b) => {
        const na = Number(a.match(/\d+/)?.[0] ?? '1');
        const nb = Number(b.match(/\d+/)?.[0] ?? '1');
        return na - nb;
      });

    const pages: RenderedPage[] = [];
    const pageStaffBands: Array<Array<{ xMin: number; xMax: number; top: number; bottom: number }>> = [];

    for (let i = 0; i < svgFiles.length; i++) {
      const svg = await fs.readFile(path.join(tmpDir, svgFiles[i]), 'utf8');
      pages.push({
        page: i,
        viewBox: parseSvgViewBox(svg),
        svg,
      });
      pageStaffBands.push(extractStaffBandsOnPage(svg));
    }

    let rawElements: RawMposElement[] = [];
    try {
      const mposXml = await fs.readFile(mposOut, 'utf8');
      rawElements = parseMposElements(mposXml);
    } catch {
      rawElements = [];
    }

    // Calibrate MPOS -> SVG viewBox coordinate ratio dynamically (MuseScore 4 default is 12.0)
    let scale = 12;
    const firstEl = rawElements[0];
    const firstBand = pageStaffBands[0]?.[0];
    if (firstEl && firstBand && firstBand.xMin > 0 && firstEl.x > 0) {
      const measuredRatio = firstEl.x / firstBand.xMin;
      if (measuredRatio > 1 && measuredRatio < 100) {
        scale = measuredRatio;
      }
    }

    const measures: MeasureBox[] = rawElements.map((el) => {
      const x = el.x / scale;
      const y = el.y / scale;
      const width = el.sx / scale;
      const height = el.sy / scale;

      const bandsOnPage = pageStaffBands[el.page] ?? [];
      const matchingBands = bandsOnPage
        .filter((b) => b.top >= y - 120 && b.bottom <= y + height + 120)
        .map((b) => ({ top: b.top, bottom: b.bottom }));

      return {
        measureIndex: el.id,
        page: el.page,
        x,
        y,
        width,
        height,
        staffBands: matchingBands.length > 0 ? matchingBands : [{ top: y, bottom: y + height }],
      };
    });

    const firstSystemTopY = measures[0]?.y ?? 2000;
    const headerTexts = extractHeaderTextBoxes(mscx, pages[0]?.svg, firstSystemTopY);

    const result: RenderedScoreLayout = { pages, measures, headerTexts };
    layoutCache.set(hash, result);
    return result;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
