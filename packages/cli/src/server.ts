import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildContinuousScore,
  buildMeasureExcerpt,
  enumerateCrossStaffExtraCombos,
  mergeScores,
  packMscz,
  type ConflictResolutionMap,
  type MergeResult,
} from '@musescore-vcs/core';
import {
  findMuseScoreBinary,
  isLayoutCached,
  isWorkerConnected,
  preRenderLayoutsBatch,
  probeWorkerBriefly,
  renderMscxToSvg,
  renderScoreWithLayout,
} from './musescore.js';

export interface MergeSession {
  scoreName: string;
  oursLabel: string;
  theirsLabel: string;
  baseMscx: string;
  oursMscx: string;
  theirsMscx: string;
  resolutions: ConflictResolutionMap;
  outputPath: string;
  onFinalize?: (mergedMscx: string, resolutions: ConflictResolutionMap) => Promise<string>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

export async function startResolverServer(
  session: MergeSession,
  port = 4173
): Promise<{ server: http.Server; url: string }> {
  const museScoreBin = await findMuseScoreBinary();
  // Briefly probe if the resident MuseScore 4 QML Render Worker (ws://127.0.0.1:4174) is already open
  await probeWorkerBriefly(200);
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');

  // Compute initial full conflict list (without resolutions) so UI can toggle choices freely
  const initialAnalysis: MergeResult = mergeScores(
    session.baseMscx,
    session.oursMscx,
    session.theirsMscx
  );

  // Pre-build continuous horizontal variants of the 3 static source scores
  const continuousBaseMscx = buildContinuousScore(session.baseMscx);
  const continuousOursMscx = buildContinuousScore(session.oursMscx);
  const continuousTheirsMscx = buildContinuousScore(session.theirsMscx);

  // Helper to collect candidate merged scores for a list of conflict IDs on top of a resolution map
  function buildPrefetchCandidates(
    mode: 'continuous' | 'page',
    baseResolutions: ConflictResolutionMap,
    conflictIds: string[]
  ): string[] {
    const out: string[] = [];
    for (const cid of conflictIds) {
      const conflict = initialAnalysis.conflicts.find((c) => c.id === cid);
      if (!conflict) continue;

      const choices: Array<'ours' | 'theirs' | 'base'> =
        conflict.changeType === 'ours-only'
          ? ['ours', 'base']
          : conflict.changeType === 'theirs-only'
            ? ['theirs', 'base']
            : conflict.changeType === 'both-identical'
              ? ['ours', 'base']
              : ['ours', 'theirs', 'base'];

      for (const ch of choices) {
        if ((baseResolutions[cid] ?? 'base') === ch) continue;
        const candidateRes: ConflictResolutionMap = { ...baseResolutions, [cid]: ch };
        const merged = mergeScores(
          session.baseMscx,
          session.oursMscx,
          session.theirsMscx,
          candidateRes
        ).mergedMscx;
        const forMode = mode === 'continuous' ? buildContinuousScore(merged) : merged;
        out.push(forMode);
      }
    }
    return out;
  }

  // Pre-compute cross-staff overlap combinations (measures where >= 2 different staves have
  // overlapping conflicts) so Horizontal Vertical-Column Stitching is 100% exact in 0ms for
  // EVERY resolution state without calling MuseScore on click!
  const continuousExtraCombos = enumerateCrossStaffExtraCombos(
    initialAnalysis.conflicts,
    initialAnalysis.measureCount,
    12
  );
  const continuousExtraMscxEntries = continuousExtraCombos.map((combo) => {
    const merged = mergeScores(
      session.baseMscx,
      session.oursMscx,
      session.theirsMscx,
      combo.resolutions
    ).mergedMscx;
    return {
      key: combo.key,
      mscx: buildContinuousScore(merged),
    };
  });

  const firstConflictId = initialAnalysis.conflicts[0]?.id;

  const continuousBundleReady = museScoreBin || isWorkerConnected()
    ? preRenderLayoutsBatch(
        [
          continuousBaseMscx,
          continuousOursMscx,
          continuousTheirsMscx,
          ...continuousExtraMscxEntries.map((e) => e.mscx),
        ],
        'high'
      ).catch(() => {})
    : Promise.resolve();

  let pageBundleReady: Promise<void> | null = null;
  function ensurePageBundleReady(): Promise<void> {
    if (!museScoreBin && !isWorkerConnected()) return Promise.resolve();
    if (!pageBundleReady) {
      const startupPageCandidates = firstConflictId
        ? buildPrefetchCandidates('page', session.resolutions, [firstConflictId])
        : [];
      pageBundleReady = preRenderLayoutsBatch(
        [session.baseMscx, session.oursMscx, session.theirsMscx, ...startupPageCandidates],
        'high'
      ).catch(() => {});
    }
    return pageBundleReady;
  }

  let savedOutputPath: string | null = null;

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
      }

      if (reqUrl.pathname === '/api/state' && req.method === 'GET') {
        const preview = mergeScores(
          session.baseMscx,
          session.oursMscx,
          session.theirsMscx,
          session.resolutions
        );
        sendJson(res, 200, {
          scoreName: session.scoreName,
          oursLabel: session.oursLabel,
          theirsLabel: session.theirsLabel,
          museScoreAvailable: Boolean(museScoreBin || isWorkerConnected()),
          museScoreBin,
          workerConnected: isWorkerConnected(),
          staves: initialAnalysis.staves,
          measureCount: initialAnalysis.measureCount,
          conflicts: initialAnalysis.conflicts,
          warnings: initialAnalysis.warnings,
          resolutions: session.resolutions,
          remainingConflicts: preview.conflicts.length,
          savedOutputPath,
        });
        return;
      }

      if (reqUrl.pathname === '/api/resolve' && req.method === 'POST') {
        const body = (await readJsonBody(req)) as {
          resolutions?: ConflictResolutionMap;
        };
        if (body.resolutions) {
          session.resolutions = { ...session.resolutions, ...body.resolutions };
        }
        const preview = mergeScores(
          session.baseMscx,
          session.oursMscx,
          session.theirsMscx,
          session.resolutions
        );
        sendJson(res, 200, {
          ok: true,
          resolutions: session.resolutions,
          remainingConflicts: preview.conflicts.length,
          status: preview.status,
        });
        return;
      }

      if (reqUrl.pathname === '/api/layouts-bundle' && req.method === 'GET') {
        const mode = reqUrl.searchParams.get('mode') === 'page' ? 'page' : 'continuous';
        if (mode === 'page') {
          await ensurePageBundleReady();
          const [base, ours, theirs] = await Promise.all([
            renderScoreWithLayout(session.baseMscx),
            renderScoreWithLayout(session.oursMscx),
            renderScoreWithLayout(session.theirsMscx),
          ]);
          sendJson(res, 200, { base, ours, theirs });
        } else {
          await continuousBundleReady;
          const [base, ours, theirs, ...extraLayouts] = await Promise.all([
            renderScoreWithLayout(continuousBaseMscx),
            renderScoreWithLayout(continuousOursMscx),
            renderScoreWithLayout(continuousTheirsMscx),
            ...continuousExtraMscxEntries.map((e) => renderScoreWithLayout(e.mscx)),
          ]);
          const extras: Record<string, typeof base> = {};
          for (let i = 0; i < continuousExtraMscxEntries.length; i++) {
            extras[continuousExtraMscxEntries[i].key] = extraLayouts[i];
          }
          sendJson(res, 200, { base, ours, theirs, extras });
        }
        return;
      }

      if (reqUrl.pathname === '/api/prefetch-layouts' && req.method === 'POST') {
        if (!museScoreBin) {
          sendJson(res, 200, { ok: true, queued: 0 });
          return;
        }
        const body = (await readJsonBody(req)) as {
          mode?: 'continuous' | 'page';
          resolutions?: ConflictResolutionMap;
          conflictIds?: string[];
        };
        const mode = body.mode === 'page' ? 'page' : 'continuous';
        const baseRes = body.resolutions ?? session.resolutions;
        const conflictIds = Array.isArray(body.conflictIds) ? body.conflictIds.slice(0, 3) : [];

        const candidates = buildPrefetchCandidates(mode, baseRes, conflictIds).filter(
          (mscx) => !isLayoutCached(mscx)
        );
        if (candidates.length > 0) {
          void preRenderLayoutsBatch(candidates, 'low').catch(() => {});
        }
        sendJson(res, 202, { ok: true, queued: candidates.length });
        return;
      }

      if (reqUrl.pathname === '/api/reset' && req.method === 'POST') {
        session.resolutions = {};
        savedOutputPath = null;
        sendJson(res, 200, {
          ok: true,
          resolutions: session.resolutions,
          remainingConflicts: initialAnalysis.conflicts.length,
          savedOutputPath: null,
        });
        return;
      }

      if (reqUrl.pathname === '/api/layout' && req.method === 'GET') {
        const version = reqUrl.searchParams.get('version') ?? 'merged';
        const mode = reqUrl.searchParams.get('mode') === 'page' ? 'page' : 'continuous';
        const resParam = reqUrl.searchParams.get('res');

        let sourceMscx: string;
        if (version === 'base') sourceMscx = session.baseMscx;
        else if (version === 'ours') sourceMscx = session.oursMscx;
        else if (version === 'theirs') sourceMscx = session.theirsMscx;
        else if (version === 'merged') {
          let effectiveResolutions: ConflictResolutionMap = session.resolutions;
          if (resParam) {
            try {
              effectiveResolutions = JSON.parse(resParam) as ConflictResolutionMap;
            } catch {
              effectiveResolutions = session.resolutions;
            }
          }
          sourceMscx = mergeScores(
            session.baseMscx,
            session.oursMscx,
            session.theirsMscx,
            effectiveResolutions
          ).mergedMscx;
        } else {
          sendJson(res, 400, { error: `Unknown version: ${version}` });
          return;
        }

        const mscxForMode =
          mode === 'continuous' ? buildContinuousScore(sourceMscx) : sourceMscx;
        const layout = await renderScoreWithLayout(mscxForMode);
        sendJson(res, 200, layout);
        return;
      }

      if (reqUrl.pathname === '/api/render' && req.method === 'GET') {
        const version = reqUrl.searchParams.get('version') ?? 'ours';
        const staffId = reqUrl.searchParams.get('staffId') || undefined;
        const measureParam = reqUrl.searchParams.get('measure');
        const contextParam = Number(reqUrl.searchParams.get('context') ?? '0');

        let sourceMscx: string;
        if (version === 'base') sourceMscx = session.baseMscx;
        else if (version === 'ours') sourceMscx = session.oursMscx;
        else if (version === 'theirs') sourceMscx = session.theirsMscx;
        else if (version === 'merged') {
          sourceMscx = mergeScores(
            session.baseMscx,
            session.oursMscx,
            session.theirsMscx,
            session.resolutions
          ).mergedMscx;
        } else {
          sendJson(res, 400, { error: `Unknown version: ${version}` });
          return;
        }

        const mscxToRender =
          measureParam !== null
            ? buildMeasureExcerpt(sourceMscx, {
                staffId,
                startMeasure: Math.max(0, Number(measureParam) - contextParam),
                endMeasure: Number(measureParam) + contextParam,
              })
            : sourceMscx;

        const svg = await renderMscxToSvg(mscxToRender);
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        });
        res.end(svg);
        return;
      }

      if (reqUrl.pathname === '/api/finalize' && req.method === 'POST') {
        const finalMerge = mergeScores(
          session.baseMscx,
          session.oursMscx,
          session.theirsMscx,
          session.resolutions
        );
        if (finalMerge.status !== 'clean') {
          sendJson(res, 400, {
            error: `${finalMerge.conflicts.length} conflict(s) still unresolved.`,
          });
          return;
        }

        let writtenPath: string;
        if (session.onFinalize) {
          writtenPath = await session.onFinalize(
            finalMerge.mergedMscx,
            session.resolutions
          );
        } else {
          const scoreFilename = session.scoreName.replace(/\.mscz$/i, '.mscx');
          const msczBytes = packMscz(
            {
              scoreFilename,
              mscx: finalMerge.mergedMscx,
              auxiliaryFiles: {},
              ephemeralFiles: {},
            },
            { includeEphemeral: false }
          );
          await fs.mkdir(path.dirname(session.outputPath), { recursive: true });
          await fs.writeFile(session.outputPath, msczBytes);
          writtenPath = session.outputPath;
        }

        savedOutputPath = writtenPath;
        sendJson(res, 200, {
          ok: true,
          outputPath: writtenPath,
        });
        return;
      }

      if (reqUrl.pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: `Unknown API route: ${reqUrl.pathname}` });
        return;
      }

      // Serve built web frontend static assets
      const safeRelPath =
        reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
      let filePath = path.join(webDistDir, safeRelPath);
      try {
        const stat = await fs.stat(filePath);
        if (stat.isDirectory()) {
          filePath = path.join(filePath, 'index.html');
        }
      } catch {
        // SPA fallback
        filePath = path.join(webDistDir, 'index.html');
      }

      try {
        const content = await fs.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        });
        res.end(content);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(
          'Web UI build not found. Run `npm run build` or start Vite dev server (`npm run dev:web`).'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: msg });
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve());
  });

  return { server, url: `http://127.0.0.1:${port}` };
}
