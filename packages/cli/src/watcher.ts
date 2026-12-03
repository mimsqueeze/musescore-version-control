import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  SCORE_TRACK_DIR,
  WorkspaceManager,
  runGit,
  summarizeMusicalChanges,
  unpackIntoRepoTrackDir,
} from './workspace.js';

export type SyncStatusKind = 'idle' | 'synced' | 'saving' | 'pushing' | 'offline-queued' | 'error';

export interface ProjectSyncStatus {
  kind: SyncStatusKind;
  message: string;
  updatedAt: string;
}

interface ActiveWatcher {
  watcher: fs.FSWatcher;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  paused: boolean;
  suppressUntil: number;
  running: boolean;
}

/**
 * Watches materialized `.mscz` files for MuseScore Studio `Ctrl+S` saves,
 * debounces writes, filters out non-musical `<eid>`/`viewsettings.json` churn,
 * auto-commits to the user's active `work/*` or `draft/*` branch, and pushes to origin.
 */
export class ScoreWatcherManager {
  private readonly workspace: WorkspaceManager;
  private readonly debounceMs: number;
  private readonly watchers = new Map<string, ActiveWatcher>();
  private readonly statuses = new Map<string, ProjectSyncStatus>();

  constructor(workspace: WorkspaceManager, debounceMs = 2500) {
    this.workspace = workspace;
    this.debounceMs = debounceMs;
  }

  getStatus(projectId: string): ProjectSyncStatus {
    return (
      this.statuses.get(projectId) ?? {
        kind: 'idle',
        message: 'Ready',
        updatedAt: new Date().toISOString(),
      }
    );
  }

  isWatching(projectId: string): boolean {
    return this.watchers.has(projectId);
  }

  private setStatus(projectId: string, kind: SyncStatusKind, message: string): void {
    this.statuses.set(projectId, { kind, message, updatedAt: new Date().toISOString() });
  }

  pause(projectId: string): void {
    const w = this.watchers.get(projectId);
    if (w) {
      w.paused = true;
      if (w.debounceTimer) {
        clearTimeout(w.debounceTimer);
        w.debounceTimer = null;
      }
    }
  }

  resume(projectId: string, graceMs = 1500): void {
    const w = this.watchers.get(projectId);
    if (w) {
      w.paused = false;
      w.suppressUntil = Date.now() + graceMs;
    }
  }

  async startWatching(projectId: string): Promise<void> {
    if (this.watchers.has(projectId)) return;
    const entry = await this.workspace.getProject(projectId);
    const targetNameLower = entry.scoreFilename.toLowerCase();

    const state: ActiveWatcher = {
      watcher: null as unknown as fs.FSWatcher,
      debounceTimer: null,
      paused: false,
      suppressUntil: 0,
      running: false,
    };

    const fsWatcher = fs.watch(entry.repoPath, (_eventType, filename) => {
      if (!filename) return;
      const lower = String(filename).toLowerCase();
      // Ignore MuseScore backup/temp files and unrelated paths
      if (lower.includes('.mscbackup') || lower.endsWith('~') || lower !== targetNameLower) {
        return;
      }
      if (state.paused || Date.now() < state.suppressUntil) return;

      if (state.debounceTimer) clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => {
        state.debounceTimer = null;
        void this.processSave(projectId);
      }, this.debounceMs);
    });

    state.watcher = fsWatcher;
    this.watchers.set(projectId, state);
    this.setStatus(projectId, 'synced', 'Watching for Ctrl+S saves');
  }

  stopWatching(projectId: string): void {
    const w = this.watchers.get(projectId);
    if (!w) return;
    if (w.debounceTimer) clearTimeout(w.debounceTimer);
    w.watcher.close();
    this.watchers.delete(projectId);
  }

  stopAll(): void {
    for (const id of [...this.watchers.keys()]) {
      this.stopWatching(id);
    }
  }

  /**
   * Unpacks the materialized `.mscz`, verifies real musical/header changes against HEAD,
   * commits to the active working/draft branch, and pushes to `origin` if present.
   */
  async processSave(projectId: string): Promise<{
    committed: boolean;
    pushed: boolean;
    commitHash?: string;
    message: string;
  }> {
    const active = this.watchers.get(projectId);
    if (active?.running) {
      return { committed: false, pushed: false, message: 'Save already in progress' };
    }
    if (active) active.running = true;

    try {
      const entry = await this.workspace.getProject(projectId);
      const msczPath = path.join(entry.repoPath, entry.scoreFilename);

      // Never commit directly onto `main`
      let branch = await this.workspace.getCurrentBranch(entry.repoPath);
      if (branch === 'main') {
        const workBranch = await this.workspace.getPersonalBranchName();
        await runGit(entry.repoPath, ['checkout', '-B', workBranch]);
        branch = workBranch;
      }

      this.setStatus(projectId, 'saving', 'Checking saved changes...');

      // Retry unpacking up to 3 times in case MuseScore is still flushing the zip file
      let formattedMscx: string | null = null;
      let lastErr: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const stat = await fsp.stat(msczPath);
          if (stat.size === 0) throw new Error('Empty .mscz file during write');
          const res = await unpackIntoRepoTrackDir(entry.repoPath, msczPath, entry.scoreFilename);
          formattedMscx = res.formattedMscx;
          break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      if (!formattedMscx) {
        throw lastErr instanceof Error ? lastErr : new Error('Failed to unpack saved .mscz');
      }

      // Semantic check against HEAD so saving without musical edits (just <eid> or viewsettings) is a no-op
      const headMscx = await this.workspace
        .getScoreXmlAtRef(entry.repoPath, 'HEAD')
        .catch(() => '');
      const changePills = headMscx ? summarizeMusicalChanges(headMscx, formattedMscx) : ['Initial'];

      if (headMscx && changePills.length === 0) {
        // Restore HEAD's score.msvcs/ so git status stays spotless
        await runGit(entry.repoPath, ['checkout', '--', SCORE_TRACK_DIR]).catch(() => {});
        this.setStatus(projectId, 'synced', 'No musical changes (skipped)');
        return { committed: false, pushed: false, message: 'No musical changes' };
      }

      const summaryText = changePills.slice(0, 4).join(', ') + (changePills.length > 4 ? ` (+${changePills.length - 4})` : '');
      const commitMsg = `Auto-save: ${summaryText || 'Update score'}`;

      await runGit(entry.repoPath, ['add', SCORE_TRACK_DIR]);
      const staged = await runGit(entry.repoPath, ['diff', '--cached', '--name-only']);
      if (!staged) {
        this.setStatus(projectId, 'synced', 'Up to date');
        return { committed: false, pushed: false, message: 'Already up to date' };
      }

      await runGit(entry.repoPath, ['commit', '-m', commitMsg]);
      const commitHash = await runGit(entry.repoPath, ['rev-parse', '--short', 'HEAD']);

      let pushed = false;
      if (await this.workspace.hasRemoteOrigin(entry.repoPath)) {
        this.setStatus(projectId, 'pushing', `Pushing ${branch} (${commitHash})...`);
        try {
          await runGit(entry.repoPath, ['push', '-u', 'origin', branch]);
          pushed = true;
          this.setStatus(projectId, 'synced', `Synced ${branch} (${commitHash})`);
        } catch {
          this.setStatus(
            projectId,
            'offline-queued',
            `Saved locally (${commitHash}); push queued`
          );
        }
      } else {
        this.setStatus(projectId, 'synced', `Saved locally (${commitHash})`);
      }

      return { committed: true, pushed, commitHash, message: commitMsg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus(projectId, 'error', msg);
      throw err;
    } finally {
      if (active) active.running = false;
    }
  }
}
