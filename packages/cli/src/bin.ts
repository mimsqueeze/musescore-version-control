#!/usr/bin/env node
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createDemoScenario } from './demo-scores.js';
import {
  finalizeGitMerge,
  getTrackDir,
  gitDiffScores,
  gitSaveScore,
  packWorkspaceToScore,
  prepareGitMerge,
  unpackScoreToWorkspace,
} from './repo.js';
import { startResolverServer } from './server.js';
import { isWorkerConnected } from './musescore.js';

function printHelp(): void {
  console.log(`
musescore-vcs (msvcs) - Semantic Git VCS & Visual Merge Resolver for MuseScore Studio

Commands:
  msvcs demo [--port 4173]                  Launch interactive demo with sample Violin/Cello conflicts
  msvcs install-plugin                      Install the persistent MuseScore 4 Render Worker QML plugin
  msvcs unpack <score.mscz>                 Unpack & canonicalize .mscz into <name>.msvcs/ for Git
  msvcs pack <name.msvcs> [out.mscz]        Repack <name>.msvcs/ back into a MuseScore Studio .mscz
  msvcs save <score.mscz> -m "<message>"    Unpack, stage, and commit score changes to Git
  msvcs diff <score.mscz> <refA> <refB>     Show semantic musical diff between two Git commits/branches
  msvcs merge <score.mscz> <branch>         3-way musical merge; opens Visual Resolver UI on conflicts
`);
}

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const [, , cmd, ...args] = process.argv;

  if (!cmd || cmd === '-h' || cmd === '--help') {
    printHelp();
    return;
  }

  if (cmd === 'demo') {
    const port = Number(getFlag(args, '--port') ?? '4173');
    const demo = createDemoScenario();
    const outPath = path.resolve(process.cwd(), 'demo-merged-duet.mscz');
    const { url } = await startResolverServer(
      {
        scoreName: demo.scoreName,
        oursLabel: demo.oursLabel,
        theirsLabel: demo.theirsLabel,
        baseMscx: demo.baseMscx,
        oursMscx: demo.oursMscx,
        theirsMscx: demo.theirsMscx,
        resolutions: {},
        outputPath: outPath,
      },
      port
    );
    console.log(`\n  MuseScore VCS Visual Merge Resolver (Demo Mode)`);
    console.log(`  Open in browser: ${url}`);
    console.log(`  Output score:    ${outPath}`);
    console.log(
      `  Render engine:   ${
        isWorkerConnected()
          ? 'Resident MuseScore 4 Worker (ws://127.0.0.1:4174)'
          : 'Headless CLI (tip: run "msvcs install-plugin" + open in MuseScore 4 for ~100ms in-process renders)'
      }\n`
    );
    return;
  }

  if (cmd === 'install-plugin') {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const srcPlugin = path.resolve(__dirname, '../../../plugin/musescore-vcs-worker.qml');

    let pluginsDir: string;
    if (process.platform === 'linux') {
      pluginsDir = path.join(os.homedir(), '.local', 'share', 'MuseScore', 'MuseScore4', 'plugins');
    } else {
      // On Windows, Documents is often redirected into OneDrive\Documents
      const oneDrivePlugins = path.join(os.homedir(), 'OneDrive', 'Documents', 'MuseScore4', 'Plugins');
      const localPlugins = path.join(os.homedir(), 'Documents', 'MuseScore4', 'Plugins');
      const hasOneDrive = await fs
        .access(path.dirname(oneDrivePlugins))
        .then(() => true)
        .catch(() => false);
      pluginsDir = hasOneDrive ? oneDrivePlugins : localPlugins;
    }

    const destPlugin = path.join(pluginsDir, 'musescore-vcs-worker.qml');

    await fs.mkdir(pluginsDir, { recursive: true });
    await fs.copyFile(srcPlugin, destPlugin);

    console.log(`\n  Installed MuseScore VCS Render Worker plugin:`);
    console.log(`  -> ${destPlugin}\n`);
    console.log(`  Next steps in MuseScore Studio 4:`);
    console.log(`  1. Open Plugins -> Plugin Manager -> Reload plugins -> Enable "MuseScore VCS Render Worker"`);
    console.log(`  2. Click Plugins -> MuseScore VCS Render Worker (leave the small window open)`);
    console.log(`  3. msvcs will auto-connect to ws://127.0.0.1:4174!\n`);
    return;
  }

  if (cmd === 'unpack') {
    const scorePath = path.resolve(args[0] ?? '');
    if (!args[0]) throw new Error('Usage: msvcs unpack <score.mscz>');
    const { trackDir } = await unpackScoreToWorkspace(scorePath);
    console.log(`Unpacked & canonicalized into ${trackDir}`);
    return;
  }

  if (cmd === 'pack') {
    const trackDir = path.resolve(args[0] ?? '');
    if (!args[0]) throw new Error('Usage: msvcs pack <name.msvcs> [output.mscz]');
    const outPath = args[1] ? path.resolve(args[1]) : undefined;
    const written = await packWorkspaceToScore(trackDir, outPath);
    console.log(`Packed MuseScore file: ${written}`);
    return;
  }

  if (cmd === 'save') {
    const scorePath = path.resolve(args[0] ?? '');
    const message = getFlag(args, '-m') ?? 'Update score';
    if (!args[0]) throw new Error('Usage: msvcs save <score.mscz> -m "<message>"');
    const { trackDir, commitHash } = await gitSaveScore(process.cwd(), scorePath, message);
    console.log(`Committed ${path.basename(trackDir)} at ${commitHash}: "${message}"`);
    return;
  }

  if (cmd === 'diff') {
    const [scoreArg, refA, refB] = args;
    if (!scoreArg || !refA || !refB) {
      throw new Error('Usage: msvcs diff <score.mscz> <refA> <refB>');
    }
    const trackDir = getTrackDir(path.resolve(scoreArg));
    const diff = await gitDiffScores(process.cwd(), trackDir, refA, refB);
    console.log(`\nSemantic Musical Diff (${refA} -> ${refB}):`);
    if (diff.metadataChanges.length === 0 && diff.measureChanges.length === 0) {
      console.log('  No musical changes.');
      return;
    }
    for (const m of diff.metadataChanges) {
      console.log(`  [meta] ${m.key}: "${m.base}" -> "${m.target}"`);
    }
    for (const c of diff.measureChanges) {
      console.log(
        `  [${c.kind}] ${c.staffName} m.${c.measureNumber}: ${c.baseSummary ?? '(none)'} -> ${c.targetSummary ?? '(removed)'}`
      );
    }
    return;
  }

  if (cmd === 'merge') {
    const [scoreArg, theirsBranch] = args;
    const port = Number(getFlag(args, '--port') ?? '4173');
    if (!scoreArg || !theirsBranch) {
      throw new Error('Usage: msvcs merge <score.mscz> <branch>');
    }
    const scorePath = path.resolve(scoreArg);
    const ctx = await prepareGitMerge(process.cwd(), scorePath, theirsBranch);

    console.log(
      `\nReviewing merge of "${ctx.theirsBranch}" with "${ctx.oursBranch}" for ${path.basename(scorePath)}...`
    );

    if (ctx.mergeResult.status === 'clean') {
      console.log(`\n  No musical or text differences found between branches.\n`);
      return;
    }

    console.log(`  Changes awaiting manual review: ${ctx.mergeResult.conflicts.length}`);
    const { url } = await startResolverServer(
      {
        scoreName: path.basename(scorePath),
        oursLabel: ctx.oursBranch,
        theirsLabel: ctx.theirsBranch,
        baseMscx: ctx.baseMscx,
        oursMscx: ctx.oursMscx,
        theirsMscx: ctx.theirsMscx,
        resolutions: {},
        outputPath: scorePath,
        onFinalize: async (_mergedMscx, resolutions) => {
          const done = await finalizeGitMerge(ctx, resolutions);
          return done.outputScorePath;
        },
      },
      port
    );
    console.log(`\n  Launch Visual Merge Resolver: ${url}\n`);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
