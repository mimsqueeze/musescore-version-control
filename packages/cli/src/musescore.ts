import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { extractHeaderTexts, parseMscx } from '@musescore-vcs/core';
import {
  isWorkerConnected,
  probeWorkerBriefly,
  renderBatchViaWorker,
  startWorkerAutoConnect,
} from './musescore-worker.js';

const execFileAsync = promisify(execFile);

// Environment passed to headless CLI MuseScore spawns:
// Setting MUSESAMPLER_PATH prevents MuseScore 4 from spending 2–6 seconds initializing
// MuseSamplerCoreLib.dll (MuseSounds audio engine) when we only need silent SVG/mpos export!
const HEADLESS_MS_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  MUSESAMPLER_PATH: process.env.MUSESAMPLER_PATH || 'disabled',
};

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
const inFlightSvgs = new Map<string, Promise<string>>();
const inFlightLayouts = new Map<string, Promise<RenderedScoreLayout>>();

// Two-lane priority serializer for MuseScore renders:
// - 'high' (live user clicks / initial bundle) always runs before 'low' (speculative prefetch).
// - If a 'high' request arrives while a 'low' CLI prefetch is running, the 'low' CLI process is
//   immediately aborted so a user's live click NEVER waits behind a stale background prefetch!
// - Only the latest queued 'low' prefetch is kept so stale background batches never pile up.
type QueuePriority = 'high' | 'low';

interface QueueItem {
  fn: (signal: AbortSignal) => Promise<void>;
  priority: QueuePriority;
  resolve: () => void;
  reject: (err: unknown) => void;
}

const highQueue: QueueItem[] = [];
let pendingLow: QueueItem | null = null;
let queueRunning = false;
let activeLowAbort: AbortController | null = null;

function pumpQueue(): void {
  if (queueRunning) return;
  const next =
    highQueue.shift() ??
    (pendingLow
      ? (() => {
          const p = pendingLow;
          pendingLow = null;
          return p;
        })()
      : null);
  if (!next) return;

  queueRunning = true;
  const controller = new AbortController();
  if (next.priority === 'low') {
    activeLowAbort = controller;
  }

  next
    .fn(controller.signal)
    .then(
      () => next.resolve(),
      (err) => next.reject(err)
    )
    .finally(() => {
      if (activeLowAbort === controller) {
        activeLowAbort = null;
      }
      queueRunning = false;
      pumpQueue();
    });
}

function runSerialized(
  fn: (signal: AbortSignal) => Promise<void>,
  priority: QueuePriority = 'high'
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const item: QueueItem = { fn, priority, resolve, reject };
    if (priority === 'high') {
      highQueue.push(item);
      // Immediately interrupt an active low-priority background CLI prefetch
      if (activeLowAbort) {
        activeLowAbort.abort();
      }
    } else {
      if (pendingLow) {
        // Supersede older not-yet-started prefetch cleanly
        pendingLow.resolve();
      }
      pendingLow = item;
    }
    pumpQueue();
  });
}

export function isLayoutCached(mscx: string): boolean {
  const hash = hashMscx(mscx);
  return layoutCache.has(hash) || inFlightLayouts.has(hash);
}

function hashMscx(mscx: string): string {
  return createHash('sha256').update(mscx).digest('hex').slice(0, 16);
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
    if (
      Number.isFinite(x1) &&
      Number.isFinite(y1) &&
      Number.isFinite(x2) &&
      Math.abs(y1 - y2) < 5
    ) {
      lines.push({ x1: Math.min(x1, x2), x2: Math.max(x1, x2), y: y1 });
    }
  }

  if (lines.length === 0) return [];

  lines.sort((a, b) => a.y - b.y);

  const bands: Array<{ xMin: number; xMax: number; top: number; bottom: number }> = [];
  let group = [lines[0]];

  for (let i = 1; i < lines.length; i++) {
    const prev = group[group.length - 1];
    const curr = lines[i];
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

  return headerStyles.slice(0, pathBoxes.length).map((style, idx) => {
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

async function buildLayoutFromDir(
  mscx: string,
  dir: string,
  prefix: string,
  mposPath: string
): Promise<RenderedScoreLayout> {
  const files = await fs.readdir(dir);
  const exactSvg = `${prefix}.svg`.toLowerCase();
  const pagedRe = new RegExp(`^${prefix}-(\\d+)\\.svg$`, 'i');

  const svgFiles = files
    .filter((f) => pagedRe.test(f) || f.toLowerCase() === exactSvg)
    .sort((a, b) => {
      const na = Number(a.match(pagedRe)?.[1] ?? '1');
      const nb = Number(b.match(pagedRe)?.[1] ?? '1');
      return na - nb;
    });

  const pages: RenderedPage[] = [];
  const pageStaffBands: Array<
    Array<{ xMin: number; xMax: number; top: number; bottom: number }>
  > = [];

  for (let i = 0; i < svgFiles.length; i++) {
    const svg = await fs.readFile(path.join(dir, svgFiles[i]), 'utf8');
    pages.push({
      page: i,
      viewBox: parseSvgViewBox(svg),
      svg,
    });
    pageStaffBands.push(extractStaffBandsOnPage(svg));
  }

  let rawElements: RawMposElement[] = [];
  try {
    const mposXml = await fs.readFile(mposPath, 'utf8');
    rawElements = parseMposElements(mposXml);
  } catch {
    rawElements = [];
  }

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

  return { pages, measures, headerTexts };
}

/**
 * Renders a batch of trimmed measure-excerpt SVGs in a SINGLE MuseScore 4 process launch
 * (`MuseScore4.exe -T 8 -j job.json`), paying Qt startup overhead only once.
 */
export async function preRenderExcerptsBatch(mscxList: string[]): Promise<void> {
  const binary = await findMuseScoreBinary();
  if (!binary) return;

  const uniquePending: Array<{ hash: string; mscx: string; resolve: (s: string) => void; reject: (e: unknown) => void }> = [];
  const seen = new Set<string>();

  for (const mscx of mscxList) {
    const hash = hashMscx(mscx);
    if (svgCache.has(hash) || inFlightSvgs.has(hash) || seen.has(hash)) continue;
    seen.add(hash);

    let resFn!: (s: string) => void;
    let rejFn!: (e: unknown) => void;
    const promise = new Promise<string>((res, rej) => {
      resFn = res;
      rejFn = rej;
    });
    inFlightSvgs.set(hash, promise);
    uniquePending.push({ hash, mscx, resolve: resFn, reject: rejFn });
  }

  if (uniquePending.length === 0) return;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-svgbatch-'));
  try {
    const jobs: Array<{ in: string; out: string }> = [];
    for (let i = 0; i < uniquePending.length; i++) {
      const inPath = path.join(tmpDir, `ex_${i}.mscx`);
      const outPath = path.join(tmpDir, `ex_${i}.svg`);
      await fs.writeFile(inPath, uniquePending[i].mscx, 'utf8');
      jobs.push({ in: inPath, out: outPath });
    }

    const jobPath = path.join(tmpDir, 'job.json');
    await fs.writeFile(jobPath, JSON.stringify(jobs), 'utf8');
    await runSerialized(async (signal) => {
      await execFileAsync(binary, ['-T', '8', '-j', jobPath], {
        timeout: 60000,
        windowsHide: true,
        env: HEADLESS_MS_ENV,
        signal,
      });
    }, 'high');

    const files = await fs.readdir(tmpDir);
    for (let i = 0; i < uniquePending.length; i++) {
      const item = uniquePending[i];
      const svgFile =
        files.find((f) => f === `ex_${i}-1.svg`) ??
        files.find((f) => f === `ex_${i}.svg`);
      if (svgFile) {
        const svg = await fs.readFile(path.join(tmpDir, svgFile), 'utf8');
        svgCache.set(item.hash, svg);
        item.resolve(svg);
      } else {
        item.reject(new Error(`Missing SVG output for excerpt ${i}`));
      }
      inFlightSvgs.delete(item.hash);
    }
  } catch (err) {
    for (const item of uniquePending) {
      inFlightSvgs.delete(item.hash);
      item.reject(err);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Renders a batch of full-score layouts (multi-page SVGs + `.mpos` coordinates) in a SINGLE
 * MuseScore 4 process launch (`MuseScore4.exe -j job.json`). Used both for initial startup
 * bundles ('high' priority) and speculative background prefetching ('low' priority) while the
 * user reads conflict cards, turning clicks into ~15ms RAM cache hits.
 */
export async function preRenderLayoutsBatch(
  mscxList: string[],
  priority: QueuePriority = 'high'
): Promise<void> {
  startWorkerAutoConnect();
  const binary = await findMuseScoreBinary();
  if (!binary && !isWorkerConnected()) return;

  // Quick pre-filter before even touching the queue
  const deduped: Array<{ hash: string; mscx: string }> = [];
  const seen = new Set<string>();
  for (const mscx of mscxList) {
    const hash = hashMscx(mscx);
    if (layoutCache.has(hash) || inFlightLayouts.has(hash) || seen.has(hash)) continue;
    seen.add(hash);
    deduped.push({ hash, mscx });
  }
  if (deduped.length === 0) return;

  await runSerialized(async (signal) => {
    const uniquePending: Array<{
      hash: string;
      mscx: string;
      resolve: (l: RenderedScoreLayout) => void;
      reject: (e: unknown) => void;
    }> = [];

    for (const entry of deduped) {
      if (layoutCache.has(entry.hash) || inFlightLayouts.has(entry.hash)) continue;
      let resFn!: (l: RenderedScoreLayout) => void;
      let rejFn!: (e: unknown) => void;
      const promise = new Promise<RenderedScoreLayout>((res, rej) => {
        resFn = res;
        rejFn = rej;
      });
      // Prevent unhandled rejection noise if nobody awaits a speculative prefetch that fails
      promise.catch(() => {});
      inFlightLayouts.set(entry.hash, promise);
      uniquePending.push({ ...entry, resolve: resFn, reject: rejFn });
    }

    if (uniquePending.length === 0) return;

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-layoutbatch-'));
    try {
      const cliJobs: Array<{ in: string; out: string[] }> = [];
      const workerJobs: Array<{ in: string; svgOut: string; mposOut: string }> = [];
      for (let i = 0; i < uniquePending.length; i++) {
        const inPath = path.join(tmpDir, `score_${i}.mscx`);
        const svgOut = path.join(tmpDir, `page_${i}.svg`);
        const mposOut = path.join(tmpDir, `pos_${i}.mpos`);
        await fs.writeFile(inPath, uniquePending[i].mscx, 'utf8');
        cliJobs.push({ in: inPath, out: [svgOut, mposOut] });
        workerJobs.push({ in: inPath, svgOut, mposOut });
      }

      const t0 = Date.now();
      let renderedVia: string | null = null;

      // 1. Prefer persistent in-process MuseScore Studio 4.7+ WebSocket worker (~80–150ms!)
      if (isWorkerConnected()) {
        const workerRes = await renderBatchViaWorker(tmpDir, workerJobs);
        if (workerRes) {
          const outFiles = await fs.readdir(tmpDir);
          const hasAllOutputs = uniquePending.every((_, i) =>
            outFiles.some((f) => f === `page_${i}.svg` || f === `page_${i}-1.svg`)
          );
          if (hasAllOutputs) {
            renderedVia = `worker:${workerRes.engine}`;
          }
        }
      }

      // 2. Transparent fallback to headless CLI `-j` with MUSESAMPLER_PATH=disabled (skips 5.6s audio init)
      if (!renderedVia) {
        if (!binary) {
          throw new Error('MuseScore 4 binary not found and Render Worker is disconnected.');
        }
        const jobPath = path.join(tmpDir, 'job.json');
        await fs.writeFile(jobPath, JSON.stringify(cliJobs), 'utf8');
        await execFileAsync(binary, ['-j', jobPath], {
          timeout: 60000,
          windowsHide: true,
          env: HEADLESS_MS_ENV,
          signal,
        });
        renderedVia = 'cli';
      }

      const dt = Date.now() - t0;
      console.log(
        `  [msvcs] Engraved ${uniquePending.length} score(s) via ${renderedVia} in ${dt} ms (${priority})`
      );

      for (let i = 0; i < uniquePending.length; i++) {
        const item = uniquePending[i];
        const layout = await buildLayoutFromDir(
          item.mscx,
          tmpDir,
          `page_${i}`,
          path.join(tmpDir, `pos_${i}.mpos`)
        );
        layoutCache.set(item.hash, layout);
        item.resolve(layout);
        inFlightLayouts.delete(item.hash);
      }
    } catch (err) {
      for (const item of uniquePending) {
        inFlightLayouts.delete(item.hash);
        item.reject(err);
      }
      if (priority === 'high') throw err;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }, priority);
}

export { isWorkerConnected, probeWorkerBriefly };

export async function renderMscxToSvg(mscx: string): Promise<string> {
  const hash = hashMscx(mscx);
  const cached = svgCache.get(hash);
  if (cached) return cached;

  const pending = inFlightSvgs.get(hash);
  if (pending) return pending;

  const binary = await findMuseScoreBinary();
  if (!binary) {
    throw new Error(
      'MuseScore 4 binary not found. Set MUSESCORE_BIN or install MuseScore Studio 4.'
    );
  }

  await preRenderExcerptsBatch([mscx]);
  const result = svgCache.get(hash);
  if (!result) throw new Error('Failed to render excerpt SVG.');
  return result;
}

export async function renderScoreWithLayout(mscx: string): Promise<RenderedScoreLayout> {
  const hash = hashMscx(mscx);
  const cached = layoutCache.get(hash);
  if (cached) return cached;

  const pending = inFlightLayouts.get(hash);
  if (pending) return pending;

  const binary = await findMuseScoreBinary();
  if (!binary) {
    throw new Error(
      'MuseScore 4 binary not found. Set MUSESCORE_BIN or install MuseScore Studio 4.'
    );
  }

  await preRenderLayoutsBatch([mscx], 'high');
  const inFlight = inFlightLayouts.get(hash);
  if (inFlight) return inFlight;
  const result = layoutCache.get(hash);
  if (!result) throw new Error('Failed to render score layout.');
  return result;
}
