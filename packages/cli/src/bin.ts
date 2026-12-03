#!/usr/bin/env node
import path from 'node:path';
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
import { startHubServer } from './hub-server.js';

function printHelp(): void {
  console.log(`
musescore-vcs (msvcs) - Semantic Git VCS & Visual Merge Resolver for MuseScore Studio

Commands:
  msvcs hub [--port 4173]                   Launch Project Hub & automatic Ctrl+S syncing server
  msvcs demo [--port 4173]                  Launch interactive demo with 32-bar String Quartet conflicts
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

  if (cmd === 'hub') {
    const port = Number(getFlag(args, '--port') ?? '4173');
    const { url, workspace } = await startHubServer(port);
    const identity = await workspace.getIdentity();
    const cfg = await workspace.loadConfig();
    console.log(`\n  MuseScore Version Control — Project Hub`);
    console.log(`  Open in browser: ${url}`);
    console.log(`  Workspace dir:   ${cfg.workspaceDir}`);
    console.log(
      `  Collaborator:    ${identity.username}${identity.ghAuthenticated ? ' (GitHub CLI connected)' : ' (local Git)'}\n`
    );
    return;
  }

  if (cmd === 'demo') {
    const port = Number(getFlag(args, '--port') ?? '4173');
    const demo = createDemoScenario();
    const outPath = path.resolve(process.cwd(), 'demo-merged-duet.mscz');
    const { url } = await startResolverServer(
      {
        scoreName: demo.scoreName,
        baseLabel: 'Base',
        baseMscx: demo.baseMscx,
        branches: [
          { id: 'ours', label: demo.oursLabel, mscx: demo.oursMscx },
          { id: 'theirs', label: demo.theirsLabel, mscx: demo.theirsMscx },
        ],
        resolutions: {},
        outputPath: outPath,
        finalizeMode: 'export',
      },
      port
    );
    console.log(`\n  MuseScore VCS Visual Merge Resolver (Demo Mode)`);
    console.log(`  Open in browser: ${url}`);
    console.log(`  Output score:    ${outPath}\n`);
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
        baseLabel: 'Base',
        baseMscx: ctx.baseMscx,
        branches: [
          { id: 'ours', label: ctx.oursBranch, mscx: ctx.oursMscx },
          { id: 'theirs', label: ctx.theirsBranch, mscx: ctx.theirsMscx },
        ],
        resolutions: {},
        outputPath: scorePath,
        finalizeMode: 'export',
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
