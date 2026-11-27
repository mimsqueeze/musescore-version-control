/**
 * Persistent WebSocket client connecting to the MuseScore Studio 4.7+ QML Render Worker
 * (`plugin/musescore-vcs-worker.qml`, listening on ws://127.0.0.1:4174).
 *
 * Uses Node.js's built-in global WebSocket (Node 22+) with zero extra npm dependencies.
 * Silently auto-connects & reconnects in the background; falls back cleanly to CLI if absent.
 */

export interface WorkerRenderJob {
  in: string;
  svgOut: string;
  mposOut: string;
}

export interface WorkerRenderResult {
  ms: number;
  engine: string;
}

interface MinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'close', listener: () => void): void;
  addEventListener(type: 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
}

type WebSocketCtor = new (url: string) => MinimalWebSocket;

const WS_OPEN = 1;
const WORKER_URL = process.env.MUSESCORE_WORKER_URL || 'ws://127.0.0.1:4174';

let ws: MinimalWebSocket | null = null;
let connecting = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let reqSeq = 1;

interface PendingRequest {
  resolve: (res: WorkerRenderResult | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingRequest>();

function getWebSocketCtor(): WebSocketCtor | null {
  const ctor = (globalThis as unknown as { WebSocket?: WebSocketCtor }).WebSocket;
  return typeof ctor === 'function' ? ctor : null;
}

function failAllPending(): void {
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    entry.resolve(null);
    pending.delete(id);
  }
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectOnce();
  }, 3000);
  if (typeof reconnectTimer.unref === 'function') {
    reconnectTimer.unref();
  }
}

function connectOnce(): void {
  if (connecting || (ws && ws.readyState === WS_OPEN)) return;
  const WebSocketImpl = getWebSocketCtor();
  if (!WebSocketImpl) return;

  connecting = true;
  let socket: MinimalWebSocket;
  try {
    socket = new WebSocketImpl(WORKER_URL);
  } catch {
    connecting = false;
    scheduleReconnect();
    return;
  }

  socket.addEventListener('open', () => {
    connecting = false;
    ws = socket;
    console.log(`  [msvcs] Connected to resident MuseScore Render Worker (${WORKER_URL})`);
  });

  socket.addEventListener('message', (ev) => {
    const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
    let msg: {
      type?: string;
      id?: string;
      ok?: boolean;
      ms?: number;
      engine?: string;
      error?: string;
    };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'render-result' && msg.id) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve({ ms: msg.ms ?? 0, engine: msg.engine ?? 'worker' });
      } else {
        console.warn(`  [msvcs] Worker render failed (${msg.error ?? 'unknown'}), falling back to CLI`);
        entry.resolve(null);
      }
    }
  });

  socket.addEventListener('close', () => {
    const wasConnected = ws === socket;
    connecting = false;
    if (wasConnected) {
      ws = null;
      console.log('  [msvcs] Disconnected from MuseScore Render Worker; using CLI fallback.');
    }
    failAllPending();
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    connecting = false;
    if (ws === socket) ws = null;
    failAllPending();
    scheduleReconnect();
  });
}

export function startWorkerAutoConnect(): void {
  if (started) return;
  started = true;
  connectOnce();
}

export function isWorkerConnected(): boolean {
  return Boolean(ws && ws.readyState === WS_OPEN);
}

/**
 * Attempts to connect briefly (up to `timeoutMs`) on initial startup so if the user
 * already has the MuseScore Worker plugin running, even the first startup batch uses it!
 */
export async function probeWorkerBriefly(timeoutMs = 200): Promise<boolean> {
  startWorkerAutoConnect();
  if (isWorkerConnected()) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isWorkerConnected()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return isWorkerConnected();
}

/**
 * Sends a batch of `.mscx -> (.svg, .mpos)` render jobs to the resident MuseScore 4 worker.
 * Returns `null` if the worker is not connected or fails, allowing transparent CLI fallback.
 */
export async function renderBatchViaWorker(
  dir: string,
  jobs: WorkerRenderJob[],
  timeoutMs = 15000
): Promise<WorkerRenderResult | null> {
  if (!ws || ws.readyState !== WS_OPEN) return null;

  const id = `r-${reqSeq++}`;
  const normalizedJobs = jobs.map((j) => ({
    in: j.in.replace(/\\/g, '/'),
    svgOut: j.svgOut.replace(/\\/g, '/'),
    mposOut: j.mposOut.replace(/\\/g, '/'),
  }));

  return new Promise<WorkerRenderResult | null>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      console.warn('  [msvcs] Worker render timed out, falling back to CLI');
      resolve(null);
    }, timeoutMs);

    pending.set(id, { resolve, timer });
    try {
      ws!.send(
        JSON.stringify({
          type: 'render',
          id,
          dir: dir.replace(/\\/g, '/'),
          jobs: normalizedJobs,
        })
      );
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      resolve(null);
    }
  });
}
