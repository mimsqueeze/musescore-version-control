import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  diffScores,
  formatXml,
  mergeScores,
  packMscz,
  unpackScore,
  type ConflictResolutionMap,
  type MergeResult,
  type ScoreDiffResult,
  type UnpackedScore,
} from '@musescore-vcs/core';

const execFileAsync = promisify(execFile);

export interface ScoreManifest {
  originalFilename: string;
  scoreFilename: string;
  updatedAt: string;
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, windowsHide: true });
  return stdout.trim();
}

export function getTrackDir(scorePath: string): string {
  const parsed = path.parse(scorePath);
  return path.join(parsed.dir, `${parsed.name}.msvcs`);
}

/**
 * Unpacks a .mscz (or .mscx) score into a Git-friendly `<name>.msvcs/` folder
 * with formatted LF XML and separated auxiliary assets (ephemeral UI caches stripped).
 */
export async function unpackScoreToWorkspace(scorePath: string): Promise<{
  trackDir: string;
  formattedMscx: string;
  unpacked: UnpackedScore;
}> {
  const raw = await fs.readFile(scorePath);
  const unpacked = unpackScore(new Uint8Array(raw), path.basename(scorePath));
  const formattedMscx = formatXml(unpacked.mscx);
  const trackDir = getTrackDir(scorePath);

  await fs.mkdir(trackDir, { recursive: true });
  await fs.writeFile(path.join(trackDir, 'score.mscx'), formattedMscx, 'utf8');

  const manifest: ScoreManifest = {
    originalFilename: path.basename(scorePath),
    scoreFilename: unpacked.scoreFilename,
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(
    path.join(trackDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );

  // Sync auxiliary assets
  const assetsDir = path.join(trackDir, 'assets');
  await fs.rm(assetsDir, { recursive: true, force: true });
  for (const [relPath, bytes] of Object.entries(unpacked.auxiliaryFiles)) {
    const dest = path.join(assetsDir, relPath);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, bytes);
  }

  return { trackDir, formattedMscx, unpacked };
}

/**
 * Repacks a `<name>.msvcs/` directory back into a valid MuseScore Studio `.mscz` file.
 */
export async function packWorkspaceToScore(
  trackDir: string,
  outputPath?: string
): Promise<string> {
  const manifestRaw = await fs.readFile(path.join(trackDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw) as ScoreManifest;
  const mscx = await fs.readFile(path.join(trackDir, 'score.mscx'), 'utf8');

  const auxiliaryFiles: Record<string, Uint8Array> = {};
  const assetsDir = path.join(trackDir, 'assets');

  async function walkAssets(dir: string, prefix = ''): Promise<void> {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walkAssets(full, rel);
        } else {
          auxiliaryFiles[rel] = new Uint8Array(await fs.readFile(full));
        }
      }
    } catch {
      // No assets directory
    }
  }
  await walkAssets(assetsDir);

  const bytes = packMscz(
    {
      scoreFilename: manifest.scoreFilename,
      mscx,
      auxiliaryFiles,
      ephemeralFiles: {},
    },
    { includeEphemeral: false }
  );

  const finalOut =
    outputPath ?? path.join(path.dirname(trackDir), manifest.originalFilename);
  await fs.writeFile(finalOut, bytes);
  return finalOut;
}

export async function gitSaveScore(
  repoRoot: string,
  scorePath: string,
  message: string
): Promise<{ trackDir: string; commitHash: string }> {
  const { trackDir } = await unpackScoreToWorkspace(scorePath);
  const relTrackDir = path.relative(repoRoot, trackDir).replace(/\\/g, '/');
  await runGit(repoRoot, ['add', relTrackDir]);
  await runGit(repoRoot, ['commit', '-m', message]);
  const commitHash = await runGit(repoRoot, ['rev-parse', '--short', 'HEAD']);
  return { trackDir, commitHash };
}

export async function gitShowScore(
  repoRoot: string,
  trackDir: string,
  ref: string
): Promise<string> {
  const relMscx = path
    .relative(repoRoot, path.join(trackDir, 'score.mscx'))
    .replace(/\\/g, '/');
  return runGit(repoRoot, ['show', `${ref}:${relMscx}`]);
}

export async function gitDiffScores(
  repoRoot: string,
  trackDir: string,
  refA: string,
  refB: string
): Promise<ScoreDiffResult> {
  const mscxA = await gitShowScore(repoRoot, trackDir, refA);
  const mscxB = await gitShowScore(repoRoot, trackDir, refB);
  return diffScores(mscxA, mscxB);
}

export interface GitMergeContext {
  repoRoot: string;
  trackDir: string;
  outputScorePath: string;
  oursBranch: string;
  theirsBranch: string;
  baseMscx: string;
  oursMscx: string;
  theirsMscx: string;
  mergeResult: MergeResult;
}

export async function prepareGitMerge(
  repoRoot: string,
  scorePath: string,
  theirsBranch: string
): Promise<GitMergeContext> {
  const trackDir = getTrackDir(scorePath);
  const oursBranch = await runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const mergeBase = await runGit(repoRoot, ['merge-base', 'HEAD', theirsBranch]);

  const [baseMscx, oursMscx, theirsMscx] = await Promise.all([
    gitShowScore(repoRoot, trackDir, mergeBase),
    gitShowScore(repoRoot, trackDir, 'HEAD'),
    gitShowScore(repoRoot, trackDir, theirsBranch),
  ]);

  const mergeResult = mergeScores(baseMscx, oursMscx, theirsMscx);

  return {
    repoRoot,
    trackDir,
    outputScorePath: scorePath,
    oursBranch,
    theirsBranch,
    baseMscx,
    oursMscx,
    theirsMscx,
    mergeResult,
  };
}

export async function finalizeGitMerge(
  ctx: GitMergeContext,
  resolutions: ConflictResolutionMap
): Promise<{ outputScorePath: string; mergedMscx: string }> {
  const finalResult = mergeScores(
    ctx.baseMscx,
    ctx.oursMscx,
    ctx.theirsMscx,
    resolutions
  );
  if (finalResult.status !== 'clean') {
    throw new Error(
      `Cannot finalize merge: ${finalResult.conflicts.length} unresolved conflict(s) remain.`
    );
  }

  await fs.writeFile(
    path.join(ctx.trackDir, 'score.mscx'),
    finalResult.mergedMscx,
    'utf8'
  );
  const outputScorePath = await packWorkspaceToScore(
    ctx.trackDir,
    ctx.outputScorePath
  );
  return { outputScorePath, mergedMscx: finalResult.mergedMscx };
}
