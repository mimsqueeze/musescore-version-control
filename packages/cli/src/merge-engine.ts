import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { formatXml, type BranchMergeInput } from '@musescore-vcs/core';
import { MergeSessionController } from './merge-session.js';
import { ScoreWatcherManager } from './watcher.js';
import {
  SCORE_TRACK_DIR,
  WorkspaceManager,
  packRepoTrackDirToMscz,
  runGit,
} from './workspace.js';

/**
 * Commits a merged `score.mscx` onto `main` using an isolated temporary Git worktree so the
 * user's active working directory / open `.mscz` file is never half-overwritten mid-commit,
 * pushes `origin main`, cleans up converged branches on `origin`, resets the user's personal
 * branch to the new `main`, and repacks the local `.mscz`.
 */
export async function commitAndPublishMain(params: {
  workspace: WorkspaceManager;
  watcher: ScoreWatcherManager;
  projectId: string;
  mergedMscx: string;
  convergedBranches: string[];
  commitMessage: string;
}): Promise<{ mainCommitHash: string; repackedPath: string }> {
  const { workspace, watcher, projectId, mergedMscx, convergedBranches, commitMessage } = params;
  const entry = await workspace.getProject(projectId);
  const hasOrigin = await workspace.hasRemoteOrigin(entry.repoPath);
  const mainRef = await workspace.getMainRef(entry.repoPath);

  const tmpWorktree = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-publish-'));
  let mainCommitHash = '';

  try {
    await runGit(entry.repoPath, ['worktree', 'add', '--detach', tmpWorktree, mainRef]);
    const trackScorePath = path.join(tmpWorktree, SCORE_TRACK_DIR, 'score.mscx');
    await fs.writeFile(trackScorePath, formatXml(mergedMscx), 'utf8');

    const { username } = await workspace.getIdentity();
    const hasName = await runGit(tmpWorktree, ['config', 'user.name']).catch(() => '');
    if (!hasName) {
      await runGit(tmpWorktree, ['config', 'user.name', username]);
      await runGit(tmpWorktree, ['config', 'user.email', `${username}@musescore-vcs.local`]);
    }

    await runGit(tmpWorktree, ['add', SCORE_TRACK_DIR]);
    const staged = await runGit(tmpWorktree, ['diff', '--cached', '--name-only']);
    if (staged) {
      await runGit(tmpWorktree, ['commit', '-m', commitMessage]);
    }
    const newMainSha = await runGit(tmpWorktree, ['rev-parse', 'HEAD']);
    mainCommitHash = await runGit(tmpWorktree, ['rev-parse', '--short', 'HEAD']);

    // Advance local `main` branch ref to the new commit
    const currentBranch = await workspace.getCurrentBranch(entry.repoPath);
    if (currentBranch === 'main') {
      await runGit(entry.repoPath, ['reset', '--hard', newMainSha]);
    } else {
      await runGit(entry.repoPath, ['branch', '-f', 'main', newMainSha]);
    }

    if (hasOrigin) {
      await runGit(entry.repoPath, ['push', 'origin', 'main']);
      // Clean up all converged remote branch refs so the next round starts cleanly from new `main`
      for (const b of convergedBranches) {
        await runGit(entry.repoPath, ['push', 'origin', '--delete', b]).catch(() => {});
      }
      await runGit(entry.repoPath, ['fetch', '--prune', 'origin']).catch(() => {});
    }
  } finally {
    await runGit(entry.repoPath, ['worktree', 'remove', '--force', tmpWorktree]).catch(() => {});
    await fs.rm(tmpWorktree, { recursive: true, force: true }).catch(() => {});
  }

  // Pause file watcher while we reset local branches & repack the local `.mscz`
  watcher.pause(projectId);
  try {
    const workBranch = await workspace.getPersonalBranchName();
    const freshMainRef = await workspace.getMainRef(entry.repoPath);
    const currentBranch = await workspace.getCurrentBranch(entry.repoPath);

    // Switch to & reset personal `work/<user>` onto the new `main`, delete merged local drafts
    if (currentBranch !== workBranch) {
      await runGit(entry.repoPath, ['checkout', '-B', workBranch, freshMainRef]);
    } else {
      await runGit(entry.repoPath, ['reset', '--hard', freshMainRef]);
    }

    for (const b of convergedBranches) {
      if (b !== workBranch && b !== 'main') {
        await runGit(entry.repoPath, ['branch', '-D', b]).catch(() => {});
      }
    }

    const repackedPath = await packRepoTrackDirToMscz(
      entry.repoPath,
      path.join(entry.repoPath, entry.scoreFilename)
    );
    return { mainCommitHash, repackedPath };
  } finally {
    watcher.resume(projectId, 2000);
  }
}

/**
 * Prepares a Strict Convergent N-branch visual merge session: gathers ALL active unmerged
 * branches (1..N) against the single shared `main` commit so zero branches ever go stale.
 */
export async function prepareConvergentMerge(params: {
  workspace: WorkspaceManager;
  watcher: ScoreWatcherManager;
  projectId: string;
  museScoreBin: string | null;
}): Promise<MergeSessionController> {
  const { workspace, watcher, projectId, museScoreBin } = params;
  const details = await workspace.getProjectDetails(projectId, false);

  if (details.activeBranches.length === 0) {
    throw new Error('No active branches have unmerged changes to review.');
  }

  const baseMscx = await workspace.getScoreXmlAtRef(details.entry.repoPath, details.mainRef);
  const branches: BranchMergeInput[] = [];
  for (const br of details.activeBranches) {
    const mscx = await workspace.getScoreXmlAtRef(details.entry.repoPath, br.ref);
    branches.push({
      id: `branch:${br.name}`,
      label: br.label,
      mscx,
    });
  }

  const convergedNames = details.activeBranches.map((b) => b.name);
  const branchSummary = details.activeBranches.map((b) => b.label).join(', ');

  return new MergeSessionController(
    {
      sessionId: `merge-${projectId}-${Date.now()}`,
      projectId,
      scoreName: details.entry.scoreFilename,
      baseLabel: 'Main',
      baseMscx,
      branches,
      resolutions: {},
      outputPath: path.join(details.entry.repoPath, details.entry.scoreFilename),
      finalizeMode: 'publish',
      onFinalize: async (mergedMscx) => {
        const { repackedPath } = await commitAndPublishMain({
          workspace,
          watcher,
          projectId,
          mergedMscx,
          convergedBranches: convergedNames,
          commitMessage: `Merge ${branchSummary} into main`,
        });
        return repackedPath;
      },
    },
    museScoreBin
  );
}

/**
 * 1-click Quick Publish shortcut: strictly allowed ONLY when there is exactly 1 active
 * unmerged branch and `main` has not diverged (`behindMain === 0`).
 */
export async function quickPublishSingleBranch(params: {
  workspace: WorkspaceManager;
  watcher: ScoreWatcherManager;
  projectId: string;
}): Promise<{ mainCommitHash: string; repackedPath: string; publishedBranch: string }> {
  const { workspace, watcher, projectId } = params;
  const details = await workspace.getProjectDetails(projectId, false);

  if (details.activeBranches.length !== 1) {
    throw new Error(
      `Quick Publish requires exactly 1 active branch (found ${details.activeBranches.length}). Use Visual Review instead.`
    );
  }
  const sole = details.activeBranches[0];
  if (sole.behindMain > 0) {
    throw new Error(
      `Branch "${sole.name}" is behind main (${sole.behindMain} commit(s)). Use Visual Review instead.`
    );
  }

  const branchMscx = await workspace.getScoreXmlAtRef(details.entry.repoPath, sole.ref);
  const { mainCommitHash, repackedPath } = await commitAndPublishMain({
    workspace,
    watcher,
    projectId,
    mergedMscx: branchMscx,
    convergedBranches: [sole.name],
    commitMessage: `Publish ${sole.label} (${sole.name}) to main`,
  });

  return { mainCommitHash, repackedPath, publishedBranch: sole.name };
}
