import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConflictResolutionMap } from '@musescore-vcs/core';
import { findMuseScoreBinary } from './musescore.js';
import { MergeSessionController, type MergeSessionConfig } from './merge-session.js';

export type MergeSession = MergeSessionConfig;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

export async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

export interface HubRouteContext {
  museScoreBin: string | null;
  getActiveSession: () => MergeSessionController | null;
  setActiveSession: (session: MergeSessionController | null) => void;
}

export type HubApiHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  reqUrl: URL,
  ctx: HubRouteContext
) => Promise<boolean>;

export interface StartServerOptions {
  port?: number;
  initialSession?: MergeSessionConfig | null;
  hubMode?: boolean;
  handleHubApi?: HubApiHandler;
}

export async function startAppServer(
  options: StartServerOptions
): Promise<{ server: http.Server; url: string }> {
  const port = options.port ?? 4173;
  const museScoreBin = await findMuseScoreBinary();
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');

  let activeSession: MergeSessionController | null = options.initialSession
    ? new MergeSessionController(options.initialSession, museScoreBin)
    : null;

  const hubCtx: HubRouteContext = {
    museScoreBin,
    getActiveSession: () => activeSession,
    setActiveSession: (next) => {
      activeSession = next;
    },
  };

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
      }

      if (reqUrl.pathname === '/api/mode' && req.method === 'GET') {
        sendJson(res, 200, {
          mode: options.hubMode ? 'hub' : 'resolver',
          hasActiveMerge: Boolean(activeSession),
          museScoreAvailable: Boolean(museScoreBin),
        });
        return;
      }

      if (options.handleHubApi && reqUrl.pathname.startsWith('/api/hub/')) {
        const handled = await options.handleHubApi(req, res, reqUrl, hubCtx);
        if (handled) return;
      }

      // Active merge session endpoints
      if (reqUrl.pathname === '/api/state' && req.method === 'GET') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        sendJson(res, 200, activeSession.getState());
        return;
      }

      if (reqUrl.pathname === '/api/resolve' && req.method === 'POST') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        const body = (await readJsonBody(req)) as { resolutions?: ConflictResolutionMap };
        sendJson(res, 200, activeSession.applyResolutions(body.resolutions ?? {}));
        return;
      }

      if (reqUrl.pathname === '/api/layouts-bundle' && req.method === 'GET') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        const mode = reqUrl.searchParams.get('mode') === 'page' ? 'page' : 'continuous';
        const bundle = await activeSession.getLayoutsBundle(mode);
        sendJson(res, 200, bundle);
        return;
      }

      if (reqUrl.pathname === '/api/prefetch-layouts' && req.method === 'POST') {
        if (!activeSession) {
          sendJson(res, 200, { ok: true, queued: 0 });
          return;
        }
        const body = (await readJsonBody(req)) as {
          mode?: 'continuous' | 'page';
          resolutions?: ConflictResolutionMap;
          conflictIds?: string[];
        };
        const mode = body.mode === 'page' ? 'page' : 'continuous';
        const conflictIds = Array.isArray(body.conflictIds) ? body.conflictIds : [];
        const queued = activeSession.queuePrefetch(mode, body.resolutions, conflictIds);
        sendJson(res, 202, { ok: true, queued });
        return;
      }

      if (reqUrl.pathname === '/api/reset' && req.method === 'POST') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        sendJson(res, 200, activeSession.reset());
        return;
      }

      if (reqUrl.pathname === '/api/layout' && req.method === 'GET') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        const version = reqUrl.searchParams.get('version') ?? 'merged';
        const mode = reqUrl.searchParams.get('mode') === 'page' ? 'page' : 'continuous';
        const resParam = reqUrl.searchParams.get('res');
        let overrideRes: ConflictResolutionMap | undefined;
        if (resParam) {
          try {
            overrideRes = JSON.parse(resParam) as ConflictResolutionMap;
          } catch {
            overrideRes = undefined;
          }
        }
        const layout = await activeSession.renderLayout(version, mode, overrideRes);
        if (!layout) {
          sendJson(res, 400, { error: `Unknown version: ${version}` });
          return;
        }
        sendJson(res, 200, layout);
        return;
      }

      if (reqUrl.pathname === '/api/render' && req.method === 'GET') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        const version = reqUrl.searchParams.get('version') ?? 'base';
        const staffId = reqUrl.searchParams.get('staffId') || undefined;
        const measureParam = reqUrl.searchParams.get('measure');
        const contextParam = Number(reqUrl.searchParams.get('context') ?? '0');

        const svg = await activeSession.renderSvg(version, {
          staffId,
          measure: measureParam !== null ? Number(measureParam) : undefined,
          context: contextParam,
        });
        if (!svg) {
          sendJson(res, 400, { error: `Unknown version: ${version}` });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        });
        res.end(svg);
        return;
      }

      if (reqUrl.pathname === '/api/finalize' && req.method === 'POST') {
        if (!activeSession) {
          sendJson(res, 404, { error: 'No active merge session.' });
          return;
        }
        try {
          const result = await activeSession.finalize();
          sendJson(res, 200, result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(res, 400, { error: msg });
        }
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

export async function startResolverServer(
  session: MergeSessionConfig,
  port = 4173
): Promise<{ server: http.Server; url: string }> {
  return startAppServer({ initialSession: session, port, hubMode: false });
}
