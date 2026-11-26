import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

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

const svgCache = new Map<string, string>();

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

    // MuseScore outputs out-1.svg for multi-page or single-page SVG exports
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
