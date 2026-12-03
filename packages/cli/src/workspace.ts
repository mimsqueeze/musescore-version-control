import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  diffScores,
  extractHeaderTexts,
  formatXml,
  packMscz,
  parseMscx,
  unpackScore,
} from '@musescore-vcs/core';
import { findMuseScoreBinary } from './musescore.js';

const execFileAsync = promisify(execFile);

export interface ProjectEntry {
  id: string;
  name: string;
  scoreFilename: string;
  repoPath: string;
  remoteUrl: string | null;
  createdAt: string;
}

export interface HubConfig {
  workspaceDir: string;
  projects: ProjectEntry[];
}

export interface HubBranchInfo {
  name: string;
  ref: string;
  label: string;
  owner: string;
  kind: 'personal' | 'draft';
  isCurrent: boolean;
  aheadOfMain: number;
  behindMain: number;
  lastCommitHash: string;
  lastCommitMessage: string;
  lastCommitAt: string;
  changeSummaries: string[];
}

export interface HubCommitInfo {
  hash: string;
  message: string;
  author: string;
  date: string;
}

export interface ProjectDetails {
  entry: ProjectEntry;
  currentBranch: string;
  mainRef: string;
  mainHeadHash: string;
  hasMainUpdate: boolean;
  activeBranches: HubBranchInfo[];
  allBranches: HubBranchInfo[];
  canQuickPublish: boolean;
  quickPublishBranch: string | null;
  mainHistory: HubCommitInfo[];
}

export interface ScoreManifest {
  originalFilename: string;
  scoreFilename: string;
  updatedAt: string;
}

export const SCORE_TRACK_DIR = 'score.msvcs';

export function sanitizeSlug(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'score'
  );
}

export function formatBranchLabel(branchName: string): string {
  if (branchName.startsWith('work/')) {
    const owner = branchName.slice('work/'.length);
    return owner.charAt(0).toUpperCase() + owner.slice(1);
  }
  if (branchName.startsWith('draft/')) {
    const parts = branchName.slice('draft/'.length).split('/');
    if (parts.length >= 2) {
      const owner = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      const slug = parts.slice(1).join('/');
      return `${owner} (${slug})`;
    }
    return branchName.slice('draft/'.length);
  }
  return branchName;
}

export function parseBranchMeta(branchName: string): {
  owner: string;
  kind: 'personal' | 'draft';
  label: string;
} {
  if (branchName.startsWith('work/')) {
    const owner = branchName.slice('work/'.length);
    return { owner, kind: 'personal', label: formatBranchLabel(branchName) };
  }
  if (branchName.startsWith('draft/')) {
    const parts = branchName.slice('draft/'.length).split('/');
    return { owner: parts[0] || 'unknown', kind: 'draft', label: formatBranchLabel(branchName) };
  }
  return { owner: 'unknown', kind: 'draft', label: branchName };
}

export async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
  });
  return stdout.trim();
}

async function runGh(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await execFileAsync('gh', args, {
    cwd,
    windowsHide: true,
    timeout: 20000,
  });
  return stdout.trim();
}

export function summarizeMusicalChanges(baseMscx: string, targetMscx: string): string[] {
  const summaries: string[] = [];
  try {
    const baseHeaders = new Map(extractHeaderTexts(parseMscx(baseMscx)).map((h) => [h.style, h.text]));
    const targetHeaders = new Map(
      extractHeaderTexts(parseMscx(targetMscx)).map((h) => [h.style, h.text])
    );
    for (const style of new Set([...baseHeaders.keys(), ...targetHeaders.keys()])) {
      if ((baseHeaders.get(style) ?? '') !== (targetHeaders.get(style) ?? '')) {
        summaries.push(style.charAt(0).toUpperCase() + style.slice(1));
      }
    }

    const diff = diffScores(baseMscx, targetMscx);
    // Group contiguous measure changes per staff for concise pills (e.g. "Violin I mm. 9–12")
    const byStaff = new Map<string, { name: string; bars: number[] }>();
    for (const mc of diff.measureChanges) {
      const entry = byStaff.get(mc.staffId) ?? { name: mc.staffName, bars: [] };
      entry.bars.push(mc.measureNumber);
      byStaff.set(mc.staffId, entry);
    }

    for (const { name, bars } of byStaff.values()) {
      bars.sort((a, b) => a - b);
      let start = bars[0];
      let prev = bars[0];
      for (let i = 1; i <= bars.length; i++) {
        if (i < bars.length && bars[i] === prev + 1) {
          prev = bars[i];
        } else {
          summaries.push(start === prev ? `${name} m.${start}` : `${name} mm. ${start}–${prev}`);
          if (i < bars.length) {
            start = bars[i];
            prev = bars[i];
          }
        }
      }
    }
  } catch {
    // Fallback gracefully if XML parse fails
  }
  return summaries;
}

/**
 * Unpacks a `.mscz`/`.mscx` directly into `<repoPath>/score.msvcs/`.
 */
export async function unpackIntoRepoTrackDir(
  repoPath: string,
  sourceScorePath: string,
  overrideOriginalFilename?: string
): Promise<{ trackDir: string; formattedMscx: string; originalFilename: string }> {
  const raw = await fs.readFile(sourceScorePath);
  const originalFilename = overrideOriginalFilename ?? path.basename(sourceScorePath);
  const unpacked = unpackScore(new Uint8Array(raw), originalFilename);
  const formattedMscx = formatXml(unpacked.mscx);
  const trackDir = path.join(repoPath, SCORE_TRACK_DIR);

  await fs.mkdir(trackDir, { recursive: true });
  await fs.writeFile(path.join(trackDir, 'score.mscx'), formattedMscx, 'utf8');

  const manifest: ScoreManifest = {
    originalFilename,
    scoreFilename: unpacked.scoreFilename,
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(
    path.join(trackDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );

  const assetsDir = path.join(trackDir, 'assets');
  await fs.rm(assetsDir, { recursive: true, force: true });
  for (const [relPath, bytes] of Object.entries(unpacked.auxiliaryFiles)) {
    const dest = path.join(assetsDir, relPath);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, bytes);
  }

  return { trackDir, formattedMscx, originalFilename };
}

/**
 * Materializes `<repoPath>/<originalFilename>` (`.mscz`) from `<repoPath>/score.msvcs/`.
 */
export async function packRepoTrackDirToMscz(
  repoPath: string,
  overrideOutputPath?: string
): Promise<string> {
  const trackDir = path.join(repoPath, SCORE_TRACK_DIR);
  const manifest = JSON.parse(
    await fs.readFile(path.join(trackDir, 'manifest.json'), 'utf8')
  ) as ScoreManifest;
  const mscx = await fs.readFile(path.join(trackDir, 'score.mscx'), 'utf8');

  const auxiliaryFiles: Record<string, Uint8Array> = {};
  const assetsDir = path.join(trackDir, 'assets');
  async function walk(dir: string, prefix = ''): Promise<void> {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        const rel = prefix ? `${prefix}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(full, rel);
        else auxiliaryFiles[rel] = new Uint8Array(await fs.readFile(full));
      }
    } catch {
      // No assets dir
    }
  }
  await walk(assetsDir);

  const bytes = packMscz(
    {
      scoreFilename: manifest.scoreFilename,
      mscx,
      auxiliaryFiles,
      ephemeralFiles: {},
    },
    { includeEphemeral: false }
  );

  const outPath = overrideOutputPath ?? path.join(repoPath, manifest.originalFilename);
  await fs.writeFile(outPath, bytes);
  return outPath;
}

export interface WorkspaceManagerOptions {
  configPath?: string;
  workspaceDir?: string;
  username?: string;
  skipGhCheck?: boolean;
}

export class WorkspaceManager {
  readonly configPath: string;
  readonly defaultWorkspaceDir: string;
  private cachedIdentity: { username: string; ghAuthenticated: boolean } | null = null;
  private readonly overrideUsername?: string;
  private readonly skipGhCheck: boolean;
  private readonly diffSummaryCache = new Map<string, string[]>();

  constructor(options: WorkspaceManagerOptions = {}) {
    this.configPath =
      options.configPath ??
      process.env.MSVCS_CONFIG_PATH ??
      path.join(os.homedir(), '.musescore-vcs', 'config.json');
    this.defaultWorkspaceDir =
      options.workspaceDir ??
      process.env.MSVCS_WORKSPACE_DIR ??
      path.join(os.homedir(), 'MuseScoreVCS');
    this.overrideUsername = options.username;
    this.skipGhCheck = Boolean(options.skipGhCheck);
  }

  async getIdentity(): Promise<{ username: string; ghAuthenticated: boolean }> {
    if (this.cachedIdentity) return this.cachedIdentity;

    if (this.overrideUsername) {
      this.cachedIdentity = {
        username: sanitizeSlug(this.overrideUsername),
        ghAuthenticated: false,
      };
      return this.cachedIdentity;
    }

    if (!this.skipGhCheck) {
      try {
        const login = await runGh(['api', 'user', '--jq', '.login']);
        if (login) {
          this.cachedIdentity = { username: sanitizeSlug(login), ghAuthenticated: true };
          return this.cachedIdentity;
        }
      } catch {
        // Fall through to git config
      }
    }

    try {
      const gitName = await runGit(os.homedir(), ['config', '--global', 'user.name']);
      if (gitName) {
        this.cachedIdentity = { username: sanitizeSlug(gitName), ghAuthenticated: false };
        return this.cachedIdentity;
      }
    } catch {
      // Fall through to OS user
    }

    this.cachedIdentity = {
      username: sanitizeSlug(os.userInfo().username || 'arranger'),
      ghAuthenticated: false,
    };
    return this.cachedIdentity;
  }

  async getPersonalBranchName(): Promise<string> {
    const { username } = await this.getIdentity();
    return `work/${username}`;
  }

  async loadConfig(): Promise<HubConfig> {
    try {
      const raw = await fs.readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<HubConfig>;
      return {
        workspaceDir: parsed.workspaceDir || this.defaultWorkspaceDir,
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      };
    } catch {
      return { workspaceDir: this.defaultWorkspaceDir, projects: [] };
    }
  }

  async saveConfig(config: HubConfig): Promise<void> {
    await fs.mkdir(path.dirname(this.configPath), { recursive: true });
    await fs.writeFile(this.configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  }

  async listProjects(): Promise<ProjectEntry[]> {
    const cfg = await this.loadConfig();
    const valid: ProjectEntry[] = [];
    for (const p of cfg.projects) {
      const exists = await fs
        .access(path.join(p.repoPath, '.git'))
        .then(() => true)
        .catch(() => false);
      if (exists) valid.push(p);
    }
    return valid;
  }

  async getProject(projectId: string): Promise<ProjectEntry> {
    const projects = await this.listProjects();
    const found = projects.find((p) => p.id === projectId);
    if (!found) throw new Error(`Project not found: ${projectId}`);
    return found;
  }

  async hasRemoteOrigin(repoPath: string): Promise<boolean> {
    try {
      const url = await runGit(repoPath, ['remote', 'get-url', 'origin']);
      return url.length > 0;
    } catch {
      return false;
    }
  }

  async fetchOriginIfPresent(repoPath: string): Promise<boolean> {
    if (!(await this.hasRemoteOrigin(repoPath))) return false;
    try {
      await runGit(repoPath, ['fetch', '--prune', 'origin']);
      return true;
    } catch {
      return false;
    }
  }

  async getMainRef(repoPath: string): Promise<string> {
    try {
      await runGit(repoPath, ['rev-parse', '--verify', 'refs/remotes/origin/main']);
      return 'origin/main';
    } catch {
      return 'main';
    }
  }

  async getCurrentBranch(repoPath: string): Promise<string> {
    return runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  }

  async getScoreXmlAtRef(repoPath: string, ref: string): Promise<string> {
    return runGit(repoPath, ['show', `${ref}:${SCORE_TRACK_DIR}/score.mscx`]);
  }

  /**
   * Creates a new score repository in `workspaceDir/<slug>` from a local `.mscz`/`.mscx`,
   * commits initial `main`, optionally creates a GitHub repository via `gh`, and checks out
   * the user's personal `work/<username>` branch with a ready-to-open `.mscz` file.
   */
  async createProject(params: {
    name: string;
    sourceMsczPath: string;
    createGitHubRepo?: boolean;
    visibility?: 'private' | 'public';
    remoteUrl?: string;
  }): Promise<ProjectEntry> {
    const cfg = await this.loadConfig();
    const slug = sanitizeSlug(params.name);
    let repoPath = path.join(cfg.workspaceDir, slug);

    // Avoid colliding with an existing directory
    let suffix = 2;
    while (
      await fs
        .access(repoPath)
        .then(() => true)
        .catch(() => false)
    ) {
      repoPath = path.join(cfg.workspaceDir, `${slug}-${suffix++}`);
    }

    await fs.mkdir(repoPath, { recursive: true });
    await runGit(repoPath, ['init', '-b', 'main']);

    // Ensure local git user identity exists in repo even in minimal test environments
    const { username } = await this.getIdentity();
    const hasName = await runGit(repoPath, ['config', 'user.name']).catch(() => '');
    if (!hasName) {
      await runGit(repoPath, ['config', 'user.name', username]);
      await runGit(repoPath, ['config', 'user.email', `${username}@musescore-vcs.local`]);
    }

    await fs.writeFile(
      path.join(repoPath, '.gitignore'),
      '*.mscz\n*.mscz~\n.mscbackup/\n.msvcs-local.json\n',
      'utf8'
    );
    await fs.writeFile(path.join(repoPath, '.gitattributes'), '* text=auto eol=lf\n', 'utf8');

    const baseFile = path.basename(params.sourceMsczPath);
    const scoreFilename = baseFile.toLowerCase().endsWith('.mscz')
      ? baseFile
      : `${slug}.mscz`;

    await unpackIntoRepoTrackDir(repoPath, params.sourceMsczPath, scoreFilename);
    await runGit(repoPath, ['add', '.gitignore', '.gitattributes', SCORE_TRACK_DIR]);
    await runGit(repoPath, ['commit', '-m', `Initial score: ${params.name}`]);

    let remoteUrl: string | null = null;
    if (params.createGitHubRepo) {
      const visFlag = params.visibility === 'public' ? '--public' : '--private';
      await runGh(
        [
          'repo',
          'create',
          slug,
          visFlag,
          '--source',
          repoPath,
          '--remote',
          'origin',
          '--push',
          '--description',
          `MuseScore collaborative score: ${params.name}`,
        ],
        repoPath
      );
      remoteUrl = await runGit(repoPath, ['remote', 'get-url', 'origin']);
    } else if (params.remoteUrl) {
      await runGit(repoPath, ['remote', 'add', 'origin', params.remoteUrl]);
      await runGit(repoPath, ['push', '-u', 'origin', 'main']);
      remoteUrl = params.remoteUrl;
    }

    // Create & switch to user's personal branch (`work/<username>`) and materialize .mscz
    const workBranch = await this.getPersonalBranchName();
    await runGit(repoPath, ['checkout', '-b', workBranch]);
    await packRepoTrackDirToMscz(repoPath, path.join(repoPath, scoreFilename));

    const entry: ProjectEntry = {
      id: `${slug}-${Date.now().toString(36)}`,
      name: params.name.trim() || slug,
      scoreFilename,
      repoPath,
      remoteUrl,
      createdAt: new Date().toISOString(),
    };

    cfg.projects.unshift(entry);
    await this.saveConfig(cfg);
    return entry;
  }

  /**
   * Clones an existing score repository (GitHub URL or local bare path), sets up the user's
   * personal `work/<username>` branch from `origin/main`, and materializes the local `.mscz`.
   */
  async joinProject(params: { repoUrl: string; name?: string }): Promise<ProjectEntry> {
    const cfg = await this.loadConfig();
    await fs.mkdir(cfg.workspaceDir, { recursive: true });

    const guessedName =
      params.name?.trim() ||
      path
        .basename(params.repoUrl.replace(/\.git$/i, ''))
        .replace(/[-_]+/g, ' ')
        .trim() ||
      'shared-score';
    const slug = sanitizeSlug(guessedName);

    let repoPath = path.join(cfg.workspaceDir, slug);
    let suffix = 2;
    while (
      await fs
        .access(repoPath)
        .then(() => true)
        .catch(() => false)
    ) {
      repoPath = path.join(cfg.workspaceDir, `${slug}-${suffix++}`);
    }

    await runGit(cfg.workspaceDir, ['clone', params.repoUrl, repoPath]);
    await runGit(repoPath, ['fetch', '--prune', 'origin']);

    const { username } = await this.getIdentity();
    const hasName = await runGit(repoPath, ['config', 'user.name']).catch(() => '');
    if (!hasName) {
      await runGit(repoPath, ['config', 'user.name', username]);
      await runGit(repoPath, ['config', 'user.email', `${username}@musescore-vcs.local`]);
    }

    // Read manifest to discover score filename
    const manifestPath = path.join(repoPath, SCORE_TRACK_DIR, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as ScoreManifest;
    const scoreFilename = manifest.originalFilename || `${slug}.mscz`;

    // Check out or create user's personal `work/<username>` branch
    const workBranch = await this.getPersonalBranchName();
    const remoteHasWork = await runGit(repoPath, [
      'rev-parse',
      '--verify',
      `refs/remotes/origin/${workBranch}`,
    ])
      .then(() => true)
      .catch(() => false);

    if (remoteHasWork) {
      await runGit(repoPath, ['checkout', '-B', workBranch, `origin/${workBranch}`]);
    } else {
      const mainRef = await this.getMainRef(repoPath);
      await runGit(repoPath, ['checkout', '-B', workBranch, mainRef]);
    }

    await packRepoTrackDirToMscz(repoPath, path.join(repoPath, scoreFilename));

    const entry: ProjectEntry = {
      id: `${slug}-${Date.now().toString(36)}`,
      name: guessedName,
      scoreFilename,
      repoPath,
      remoteUrl: params.repoUrl,
      createdAt: new Date().toISOString(),
    };

    cfg.projects.unshift(entry);
    await this.saveConfig(cfg);
    return entry;
  }

  async removeProject(projectId: string): Promise<void> {
    const cfg = await this.loadConfig();
    cfg.projects = cfg.projects.filter((p) => p.id !== projectId);
    await this.saveConfig(cfg);
  }

  /**
   * Lists all work/* and draft/* branches (local + remote), computing ahead/behind counts
   * and semantic musical change summaries relative to `main`.
   */
  async getProjectDetails(projectId: string, skipFetch = false): Promise<ProjectDetails> {
    const entry = await this.getProject(projectId);
    if (!skipFetch) {
      await this.fetchOriginIfPresent(entry.repoPath);
    }

    const mainRef = await this.getMainRef(entry.repoPath);
    const mainHeadHash = await runGit(entry.repoPath, ['rev-parse', '--short', mainRef]);
    const currentBranch = await this.getCurrentBranch(entry.repoPath);

    // Collect local and remote branch refs under work/* and draft/*
    const refLines = await runGit(entry.repoPath, [
      'for-each-ref',
      '--format=%(refname)|%(objectname:short)|%(committerdate:iso-strict)|%(subject)',
      'refs/heads/work/',
      'refs/heads/draft/',
      'refs/remotes/origin/work/',
      'refs/remotes/origin/draft/',
    ]).catch(() => '');

    const byBranchName = new Map<
      string,
      {
        name: string;
        localRef?: string;
        remoteRef?: string;
        hash: string;
        date: string;
        subject: string;
      }
    >();

    for (const line of refLines.split(/\r?\n/).filter(Boolean)) {
      const [fullRef, hash, date, ...subjectParts] = line.split('|');
      const subject = subjectParts.join('|');
      let name: string;
      let isRemote = false;
      if (fullRef.startsWith('refs/heads/')) {
        name = fullRef.slice('refs/heads/'.length);
      } else if (fullRef.startsWith('refs/remotes/origin/')) {
        name = fullRef.slice('refs/remotes/origin/'.length);
        isRemote = true;
      } else {
        continue;
      }

      const existing = byBranchName.get(name);
      if (!existing) {
        byBranchName.set(name, {
          name,
          localRef: isRemote ? undefined : name,
          remoteRef: isRemote ? `origin/${name}` : undefined,
          hash,
          date,
          subject,
        });
      } else {
        if (isRemote) existing.remoteRef = `origin/${name}`;
        else {
          existing.localRef = name;
          existing.hash = hash;
          existing.date = date;
          existing.subject = subject;
        }
      }
    }

    let mainMscxCache: string | null = null;
    const allBranches: HubBranchInfo[] = [];

    for (const item of byBranchName.values()) {
      // Pick the freshest ref when both local & remote exist
      let ref = item.localRef ?? item.remoteRef!;
      if (item.localRef && item.remoteRef) {
        const remoteAhead = Number(
          await runGit(entry.repoPath, [
            'rev-list',
            '--count',
            `${item.localRef}..${item.remoteRef}`,
          ]).catch(() => '0')
        );
        if (remoteAhead > 0) ref = item.remoteRef;
      }

      const [aheadStr, behindStr] = (
        await runGit(entry.repoPath, [
          'rev-list',
          '--left-right',
          '--count',
          `${ref}...${mainRef}`,
        ]).catch(() => '0\t0')
      ).split(/\s+/);
      const aheadOfMain = Number(aheadStr || '0');
      const behindMain = Number(behindStr || '0');

      let changeSummaries: string[] = [];
      if (aheadOfMain > 0) {
        const cacheKey = `${mainHeadHash}:${item.hash}`;
        const cached = this.diffSummaryCache.get(cacheKey);
        if (cached) {
          changeSummaries = cached;
        } else {
          try {
            if (mainMscxCache === null) {
              mainMscxCache = await this.getScoreXmlAtRef(entry.repoPath, mainRef);
            }
            const branchMscx = await this.getScoreXmlAtRef(entry.repoPath, ref);
            changeSummaries = summarizeMusicalChanges(mainMscxCache, branchMscx);
            this.diffSummaryCache.set(cacheKey, changeSummaries);
          } catch {
            changeSummaries = [];
          }
        }
      }

      const meta = parseBranchMeta(item.name);
      allBranches.push({
        name: item.name,
        ref,
        label: meta.label,
        owner: meta.owner,
        kind: meta.kind,
        isCurrent: item.name === currentBranch,
        aheadOfMain,
        behindMain,
        lastCommitHash: item.hash,
        lastCommitMessage: item.subject,
        lastCommitAt: item.date,
        changeSummaries,
      });
    }

    allBranches.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      if (a.aheadOfMain > 0 !== b.aheadOfMain > 0) return a.aheadOfMain > 0 ? -1 : 1;
      return b.lastCommitAt.localeCompare(a.lastCommitAt);
    });

    const activeBranches = allBranches.filter((b) => b.aheadOfMain > 0);
    const currentInfo = allBranches.find((b) => b.isCurrent);
    const hasMainUpdate = Boolean(currentInfo && currentInfo.behindMain > 0);

    // Quick Publish allowed strictly when there is ONLY 1 active branch and main has not diverged
    const canQuickPublish = activeBranches.length === 1 && activeBranches[0].behindMain === 0;
    const quickPublishBranch = canQuickPublish ? activeBranches[0].name : null;

    // Recent published history on `main`
    const logRaw = await runGit(entry.repoPath, [
      'log',
      mainRef,
      '-n',
      '12',
      '--format=%h|%s|%an|%cI',
    ]).catch(() => '');

    const mainHistory: HubCommitInfo[] = logRaw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, message, author, date] = line.split('|');
        return { hash, message, author, date };
      });

    return {
      entry,
      currentBranch,
      mainRef,
      mainHeadHash,
      hasMainUpdate,
      activeBranches,
      allBranches,
      canQuickPublish,
      quickPublishBranch,
      mainHistory,
    };
  }

  /**
   * Syncs with origin: pulls latest refs, and if the user's current branch has no unmerged edits
   * while `origin/main` advanced (e.g. another collaborator just published a merge round),
   * cleanly resets the user's personal branch to `origin/main` and repacks the local `.mscz`.
   */
  async syncProject(projectId: string): Promise<{ updatedMain: boolean; repackedPath: string | null }> {
    const entry = await this.getProject(projectId);
    await this.fetchOriginIfPresent(entry.repoPath);

    const mainRef = await this.getMainRef(entry.repoPath);
    const currentBranch = await this.getCurrentBranch(entry.repoPath);

    // Keep local `main` aligned with `origin/main` when safe
    if (mainRef === 'origin/main') {
      if (currentBranch === 'main') {
        await runGit(entry.repoPath, ['reset', '--hard', 'origin/main']);
      } else {
        await runGit(entry.repoPath, ['branch', '-f', 'main', 'origin/main']).catch(() => {});
      }
    }

    const workBranch = await this.getPersonalBranchName();
    if (currentBranch === 'main') {
      await runGit(entry.repoPath, ['checkout', '-B', workBranch, mainRef]);
      const repackedPath = await packRepoTrackDirToMscz(
        entry.repoPath,
        path.join(entry.repoPath, entry.scoreFilename)
      );
      return { updatedMain: true, repackedPath };
    }

    const [aheadStr, behindStr] = (
      await runGit(entry.repoPath, [
        'rev-list',
        '--left-right',
        '--count',
        `${currentBranch}...${mainRef}`,
      ]).catch(() => '0\t0')
    ).split(/\s+/);
    const ahead = Number(aheadStr || '0');
    const behind = Number(behindStr || '0');

    // If current branch was cleanly merged & pruned on remote (no unmerged work, or remote branch gone while behind)
    const remoteBranchExists = await runGit(entry.repoPath, [
      'rev-parse',
      '--verify',
      `refs/remotes/origin/${currentBranch}`,
    ])
      .then(() => true)
      .catch(() => false);

    if (behind > 0 && (ahead === 0 || (mainRef === 'origin/main' && !remoteBranchExists))) {
      await runGit(entry.repoPath, ['reset', '--hard', mainRef]);
      const repackedPath = await packRepoTrackDirToMscz(
        entry.repoPath,
        path.join(entry.repoPath, entry.scoreFilename)
      );
      return { updatedMain: true, repackedPath };
    }

    // If current branch has remote updates ahead of local (same user on another computer)
    if (remoteBranchExists) {
      const remoteAhead = Number(
        await runGit(entry.repoPath, [
          'rev-list',
          '--count',
          `${currentBranch}..origin/${currentBranch}`,
        ]).catch(() => '0')
      );
      if (remoteAhead > 0) {
        await runGit(entry.repoPath, ['merge', '--ff-only', `origin/${currentBranch}`]).catch(
          () => {}
        );
        const repackedPath = await packRepoTrackDirToMscz(
          entry.repoPath,
          path.join(entry.repoPath, entry.scoreFilename)
        );
        return { updatedMain: true, repackedPath };
      }
    }

    return { updatedMain: false, repackedPath: null };
  }

  async createNamedDraft(projectId: string, rawSlug: string): Promise<{ branchName: string; msczPath: string }> {
    const entry = await this.getProject(projectId);
    await this.fetchOriginIfPresent(entry.repoPath);
    const { username } = await this.getIdentity();
    const slug = sanitizeSlug(rawSlug);
    const branchName = `draft/${username}/${slug}`;
    const mainRef = await this.getMainRef(entry.repoPath);

    await runGit(entry.repoPath, ['checkout', '-B', branchName, mainRef]);
    const msczPath = await packRepoTrackDirToMscz(
      entry.repoPath,
      path.join(entry.repoPath, entry.scoreFilename)
    );
    return { branchName, msczPath };
  }

  async switchBranch(projectId: string, branchName: string): Promise<{ branchName: string; msczPath: string }> {
    if (branchName === 'main') {
      throw new Error('Editing directly on main is disabled; switch to a work/ or draft/ branch.');
    }
    const entry = await this.getProject(projectId);
    await this.fetchOriginIfPresent(entry.repoPath);

    const localExists = await runGit(entry.repoPath, [
      'rev-parse',
      '--verify',
      `refs/heads/${branchName}`,
    ])
      .then(() => true)
      .catch(() => false);

    if (localExists) {
      await runGit(entry.repoPath, ['checkout', branchName]);
    } else {
      await runGit(entry.repoPath, ['checkout', '-B', branchName, `origin/${branchName}`]);
    }

    const msczPath = await packRepoTrackDirToMscz(
      entry.repoPath,
      path.join(entry.repoPath, entry.scoreFilename)
    );
    return { branchName, msczPath };
  }

  async discardBranch(projectId: string, branchName: string): Promise<{ currentBranch: string; msczPath: string }> {
    if (branchName === 'main') {
      throw new Error('Cannot discard the main branch.');
    }
    const entry = await this.getProject(projectId);
    const current = await this.getCurrentBranch(entry.repoPath);
    const mainRef = await this.getMainRef(entry.repoPath);
    const workBranch = await this.getPersonalBranchName();

    if (current === branchName) {
      if (branchName === workBranch) {
        // Reset user's personal branch cleanly back to main
        await runGit(entry.repoPath, ['reset', '--hard', mainRef]);
      } else {
        await runGit(entry.repoPath, ['checkout', '-B', workBranch, mainRef]);
        await runGit(entry.repoPath, ['branch', '-D', branchName]).catch(() => {});
      }
    } else {
      await runGit(entry.repoPath, ['branch', '-D', branchName]).catch(() => {});
    }

    if (await this.hasRemoteOrigin(entry.repoPath)) {
      await runGit(entry.repoPath, ['push', 'origin', '--delete', branchName]).catch(() => {});
    }

    const nextBranch = await this.getCurrentBranch(entry.repoPath);
    const msczPath = await packRepoTrackDirToMscz(
      entry.repoPath,
      path.join(entry.repoPath, entry.scoreFilename)
    );
    return { currentBranch: nextBranch, msczPath };
  }

  async openInMuseScore(projectId: string): Promise<{ msczPath: string; launched: boolean; branch: string }> {
    const entry = await this.getProject(projectId);
    await this.syncProject(projectId);

    let current = await this.getCurrentBranch(entry.repoPath);
    if (current === 'main') {
      const workBranch = await this.getPersonalBranchName();
      const mainRef = await this.getMainRef(entry.repoPath);
      await runGit(entry.repoPath, ['checkout', '-B', workBranch, mainRef]);
      current = workBranch;
    }

    const msczPath = path.join(entry.repoPath, entry.scoreFilename);
    const exists = await fs
      .access(msczPath)
      .then(() => true)
      .catch(() => false);
    if (!exists) {
      await packRepoTrackDirToMscz(entry.repoPath, msczPath);
    }

    const binary = await findMuseScoreBinary();
    if (binary) {
      const child = spawn(binary, [msczPath], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { msczPath, launched: true, branch: current };
    }
    return { msczPath, launched: false, branch: current };
  }
}
