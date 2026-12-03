import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitMerge,
  Loader2,
  Moon,
  Music2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Sun,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { getBranchAccent } from '../utils/palette.ts';
import type { HubProjectDetails, HubStatusResponse } from '../types.ts';

interface HubViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onEnterMerge: () => void;
}

function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function HubView({ theme, onToggleTheme, onEnterMerge }: HubViewProps) {
  const isDark = theme === 'dark';

  const [status, setStatus] = useState<HubStatusResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [details, setDetails] = useState<HubProjectDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Modals & inline forms
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSourcePath, setCreateSourcePath] = useState('');
  const [createOnGitHub, setCreateOnGitHub] = useState(true);
  const [createVisibility, setCreateVisibility] = useState<'private' | 'public'>('private');

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinUrl, setJoinUrl] = useState('');
  const [joinName, setJoinName] = useState('');

  const [showDraftInput, setShowDraftInput] = useState(false);
  const [draftSlug, setDraftSlug] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/hub/status');
      if (!res.ok) throw new Error(`Status failed (${res.status})`);
      const data = (await res.json()) as HubStatusResponse;
      setStatus(data);
      setSelectedProjectId((prev) => {
        if (prev && data.projects.some((p) => p.id === prev)) return prev;
        return data.projects[0]?.id ?? null;
      });
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to load Hub status',
      });
    }
  }, []);

  const loadProjectDetails = useCallback(async (projectId: string, withFetch = false) => {
    setLoadingDetails(true);
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(projectId)}${withFetch ? '?fetch=1' : ''}`
      );
      if (!res.ok) throw new Error(`Failed to load project (${res.status})`);
      const data = (await res.json()) as HubProjectDetails;
      setDetails(data);
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to load project',
      });
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!selectedProjectId) {
      setDetails(null);
      return;
    }
    void loadProjectDetails(selectedProjectId, false);
  }, [selectedProjectId, loadProjectDetails]);

  // Lightweight 4s polling so background Ctrl+S auto-saves appear live in the Hub UI
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadStatus();
      if (selectedProjectId && !busyAction) {
        fetch(`/api/hub/projects/${encodeURIComponent(selectedProjectId)}`)
          .then((r) => (r.ok ? (r.json() as Promise<HubProjectDetails>) : null))
          .then((d) => {
            if (d) setDetails(d);
          })
          .catch(() => {});
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [loadStatus, selectedProjectId, busyAction]);

  async function runAction(label: string, fn: () => Promise<void>) {
    setBusyAction(label);
    setToast(null);
    try {
      await fn();
      await loadStatus();
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    await runAction('Creating score project...', async () => {
      const res = await fetch('/api/hub/projects/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: createName,
          sourceMsczPath: createSourcePath,
          createGitHubRepo: createOnGitHub,
          visibility: createVisibility,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to create project');
      setShowCreateModal(false);
      setCreateName('');
      setCreateSourcePath('');
      setSelectedProjectId(data.id);
      setDetails(data);
      setToast({ kind: 'ok', text: `Created "${data.name}" and checked out ${data.currentBranch}` });
    });
  }

  async function handleJoinProject(e: React.FormEvent) {
    e.preventDefault();
    await runAction('Cloning shared score...', async () => {
      const res = await fetch('/api/hub/projects/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: joinUrl, name: joinName || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to join project');
      setShowJoinModal(false);
      setJoinUrl('');
      setJoinName('');
      setSelectedProjectId(data.id);
      setDetails(data);
      setToast({ kind: 'ok', text: `Joined "${data.name}" on branch ${data.currentBranch}` });
    });
  }

  async function handleOpenMuseScore() {
    if (!details) return;
    await runAction('Opening in MuseScore Studio...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(details.id)}/open`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to open score');
      setToast({
        kind: 'ok',
        text: data.launched
          ? `Opened ${details.scoreFilename} in MuseScore Studio — Ctrl+S auto-syncs to ${data.branch}`
          : `Score ready at ${data.msczPath} (watching for saves on ${data.branch})`,
      });
      await loadProjectDetails(details.id, false);
    });
  }

  async function handleSyncFromGitHub() {
    if (!details) return;
    await runAction('Syncing with GitHub...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(details.id)}/sync`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Sync failed');
      setDetails(data.details);
      setToast({
        kind: 'ok',
        text: data.updatedMain
          ? 'Synced latest main updates and refreshed local .mscz'
          : 'Fetched latest branches from GitHub',
      });
    });
  }

  async function handleSaveNow() {
    if (!details) return;
    await runAction('Checking & syncing local save...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(details.id)}/save-now`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      setDetails(data.details);
      setToast({
        kind: 'ok',
        text: data.committed
          ? `${data.message}${data.pushed ? ' (pushed to GitHub)' : ' (saved locally)'}`
          : data.message,
      });
    });
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!details || !draftSlug.trim()) return;
    await runAction('Creating named draft...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(details.id)}/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: draftSlug }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to create draft');
      setDetails(data.details);
      setShowDraftInput(false);
      setDraftSlug('');
      setToast({ kind: 'ok', text: `Switched to new draft ${data.branchName}` });
    });
  }

  async function handleSwitchBranch(branchName: string) {
    if (!details) return;
    await runAction(`Switching to ${branchName}...`, async () => {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(details.id)}/switch-branch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branchName }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Switch failed');
      setDetails(data.details);
      setToast({ kind: 'ok', text: `Switched workspace to ${branchName}` });
    });
  }

  async function handleDiscardBranch(branchName: string) {
    if (!details) return;
    await runAction(`Discarding ${branchName}...`, async () => {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(details.id)}/discard-branch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branchName }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Discard failed');
      setConfirmDiscard(null);
      setDetails(data.details);
      setToast({ kind: 'ok', text: `Discarded ${branchName}` });
    });
  }

  async function handleQuickPublish() {
    if (!details) return;
    await runAction('Publishing directly to main...', async () => {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(details.id)}/quick-publish`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Quick publish failed');
      setDetails(data.details);
      setToast({
        kind: 'ok',
        text: `Published ${data.publishedBranch} directly to main (${data.mainCommitHash})`,
      });
    });
  }

  async function handleStartVisualMerge() {
    if (!details) return;
    await runAction('Preparing visual merge resolver...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(details.id)}/merge/start`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to start merge session');
      onEnterMerge();
    });
  }

  async function handleRemoveProject(projectId: string) {
    await runAction('Removing from Hub...', async () => {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to remove project');
      setSelectedProjectId(null);
      setDetails(null);
    });
  }

  return (
    <div
      data-theme={theme}
      className={`flex h-screen flex-col overflow-hidden transition-colors duration-200 ${
        isDark ? 'bg-[#171614] text-stone-100' : 'bg-[#efeae0] text-stone-900'
      }`}
    >
      {/* Top Bar */}
      <header
        className={`flex shrink-0 items-center justify-between gap-4 border-b px-6 py-3 backdrop-blur ${
          isDark
            ? 'border-stone-800 bg-[#1e1d1a]/95'
            : 'border-stone-300/75 bg-[#fcfbf7]/95'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
              isDark
                ? 'border-stone-700 bg-stone-800 text-stone-200'
                : 'border-stone-300/80 bg-[#f8f4e8] text-stone-800'
            }`}
          >
            <GitMerge className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-serif text-lg font-semibold leading-tight tracking-tight">
              MuseScore Version Control
            </h1>
            <p className={`text-[11px] ${isDark ? 'text-stone-400' : 'text-stone-500'}`}>
              Project Hub · Collaborator:{' '}
              <span className="font-mono font-medium">{status?.username ?? '...'}</span>
              {status?.ghAuthenticated && (
                <span className="ml-2 text-emerald-600 dark:text-emerald-400">
                  ● GitHub connected
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {busyAction && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
                isDark
                  ? 'border-stone-700 bg-stone-900 text-stone-300'
                  : 'border-stone-300 bg-white text-stone-600'
              }`}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {busyAction}
            </span>
          )}
          <button
            onClick={onToggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
              isDark
                ? 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 hover:text-white'
                : 'border-stone-300 bg-white text-stone-600 hover:bg-stone-50 hover:text-stone-950'
            }`}
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {toast && (
        <div
          className={`flex shrink-0 items-center justify-between border-b px-6 py-2 text-xs ${
            toast.kind === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
              : isDark
                ? 'border-emerald-800/60 bg-emerald-950/50 text-emerald-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {toast.kind === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
            {toast.text}
          </span>
          <button onClick={() => setToast(null)} className="opacity-60 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Body: Left Project Rail + Main Score Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Score Projects */}
        <aside
          className={`flex w-[290px] shrink-0 flex-col border-r ${
            isDark
              ? 'border-stone-800 bg-[#1c1b18]'
              : 'border-stone-300/75 bg-[#f7f4ec]'
          }`}
        >
          <div className="space-y-2 border-b border-current/10 p-4">
            <button
              onClick={() => setShowCreateModal(true)}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                isDark
                  ? 'bg-stone-100 text-stone-950 hover:bg-white'
                  : 'bg-stone-900 text-[#fcfbf7] hover:bg-stone-800'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              New Score Project
            </button>
            <button
              onClick={() => setShowJoinModal(true)}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isDark
                  ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500'
                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              Join via GitHub URL
            </button>
          </div>

          <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-50">
              Your Scores ({status?.projects.length ?? 0})
            </div>
            {(status?.projects ?? []).length === 0 ? (
              <div className="rounded-lg border border-dashed border-current/15 p-4 text-center text-xs opacity-60">
                No score projects yet. Import a `.mscz` or join a shared GitHub repo to get started.
              </div>
            ) : (
              (status?.projects ?? []).map((p) => {
                const active = p.id === selectedProjectId;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProjectId(p.id)}
                    className={`flex w-full flex-col gap-1 rounded-xl border p-3 text-left transition ${
                      active
                        ? isDark
                          ? 'border-stone-500 bg-stone-800/80'
                          : 'border-stone-400 bg-white shadow-2xs'
                        : isDark
                          ? 'border-transparent hover:bg-stone-800/40'
                          : 'border-transparent hover:bg-white/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-serif text-sm font-semibold">{p.name}</span>
                      {p.activeUnmergedCount > 0 && (
                        <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          {p.activeUnmergedCount}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] opacity-65">
                      <span className="truncate font-mono">{p.currentBranch}</span>
                      {p.watching && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          ● live
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-current/10 px-4 py-2.5 text-[10px] opacity-55">
            Workspace: <span className="font-mono">{status?.workspaceDir ?? '~/MuseScoreVCS'}</span>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-6">
          {!details ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div
                className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border ${
                  isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-300'
                    : 'border-stone-300 bg-[#f8f4e8] text-stone-700'
                }`}
              >
                <Music2 className="h-7 w-7" />
              </div>
              <h2 className="font-serif text-xl font-semibold">
                {loadingDetails ? 'Loading score project...' : 'Select or create a score project'}
              </h2>
              <p className="mt-2 max-w-md text-sm opacity-65">
                Each score keeps <code className="font-mono">main</code> as the source of truth.
                Your <code className="font-mono">Ctrl+S</code> saves sync automatically to your
                personal branch, and all active branches converge cleanly into{' '}
                <code className="font-mono">main</code> together.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-6">
              {/* Project Title & Sync Actions */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-serif text-2xl font-semibold tracking-tight">
                      {details.name}
                    </h2>
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                        isDark
                          ? 'border-stone-700 bg-stone-900 text-stone-300'
                          : 'border-stone-300 bg-white text-stone-600'
                      }`}
                    >
                      {details.scoreFilename}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs opacity-65">
                    <span>
                      Main @ <code className="font-mono">{details.mainHeadHash}</code>
                    </span>
                    {details.remoteUrl && (
                      <a
                        href={details.remoteUrl.replace(/\.git$/, '')}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                      >
                        GitHub Repo <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    disabled={Boolean(busyAction)}
                    onClick={handleSyncFromGitHub}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      isDark
                        ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500'
                        : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sync from GitHub
                  </button>
                  <button
                    disabled={Boolean(busyAction)}
                    onClick={() => handleRemoveProject(details.id)}
                    title="Unregister project from Hub (keeps local files)"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition disabled:opacity-50 ${
                      isDark
                        ? 'border-stone-800 text-stone-400 hover:border-rose-700 hover:text-rose-300'
                        : 'border-stone-300 text-stone-500 hover:border-rose-300 hover:text-rose-700'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Active Workspace Banner */}
              <section
                className={`rounded-2xl border p-5 ${
                  isDark
                    ? 'border-stone-800 bg-[#1e1d1a]'
                    : 'border-stone-300/80 bg-[#fcfbf7] shadow-2xs'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-4 w-4 text-indigo-500" />
                      <span className="text-xs font-medium opacity-70">Your Active Branch</span>
                      <code
                        className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${
                          isDark
                            ? 'bg-indigo-950/70 text-indigo-300'
                            : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {details.currentBranch}
                      </code>
                    </div>
                    <p className="text-xs opacity-65">
                      Status:{' '}
                      <span className="font-medium opacity-100">{details.syncStatus.message}</span>
                      {details.hasMainUpdate && (
                        <span className="ml-2 font-semibold text-amber-600 dark:text-amber-400">
                          · New main available (click Sync)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      disabled={Boolean(busyAction)}
                      onClick={handleOpenMuseScore}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                        isDark
                          ? 'bg-stone-100 text-stone-950 hover:bg-white'
                          : 'bg-stone-900 text-[#fcfbf7] hover:bg-stone-800'
                      }`}
                    >
                      <Music2 className="h-3.5 w-3.5" />
                      Open in MuseScore Studio
                    </button>
                    <button
                      disabled={Boolean(busyAction)}
                      onClick={handleSaveNow}
                      title="Immediately check local .mscz, commit musical edits, and push"
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition disabled:opacity-50 ${
                        isDark
                          ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save &amp; Push Now
                    </button>
                    <button
                      disabled={Boolean(busyAction)}
                      onClick={() => setShowDraftInput((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition disabled:opacity-50 ${
                        isDark
                          ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Named Draft
                    </button>
                  </div>
                </div>

                {showDraftInput && (
                  <form
                    onSubmit={handleCreateDraft}
                    className="mt-4 flex items-center gap-2 border-t border-current/10 pt-3"
                  >
                    <input
                      type="text"
                      value={draftSlug}
                      onChange={(e) => setDraftSlug(e.target.value)}
                      placeholder="Draft name (e.g. brass-reharm or alt-ending)"
                      className={`flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none ${
                        isDark
                          ? 'border-stone-700 bg-stone-900 text-stone-100 focus:border-stone-500'
                          : 'border-stone-300 bg-white text-stone-900 focus:border-stone-500'
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={!draftSlug.trim() || Boolean(busyAction)}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      Create Draft
                    </button>
                  </form>
                )}

                {details.allBranches.length > 1 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-current/10 pt-3 text-xs">
                    <span className="text-[11px] opacity-60">Switch branch:</span>
                    {details.allBranches.map((br) => (
                      <button
                        key={br.name}
                        disabled={br.isCurrent || Boolean(busyAction)}
                        onClick={() => handleSwitchBranch(br.name)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                          br.isCurrent
                            ? isDark
                              ? 'border-indigo-500 bg-indigo-950/60 text-indigo-200'
                              : 'border-indigo-400 bg-indigo-50 text-indigo-700'
                            : isDark
                              ? 'border-stone-700 text-stone-300 hover:border-stone-500'
                              : 'border-stone-300 bg-white text-stone-600 hover:border-stone-400'
                        }`}
                      >
                        {br.name}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Active Unmerged Branches (Strict Convergent Merge Round) */}
              <section
                className={`rounded-2xl border p-5 ${
                  isDark
                    ? 'border-stone-800 bg-[#1e1d1a]'
                    : 'border-stone-300/80 bg-[#fcfbf7] shadow-2xs'
                }`}
              >
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-amber-600" />
                      <h3 className="font-serif text-base font-semibold">
                        Active Unmerged Branches ({details.activeBranches.length})
                      </h3>
                    </div>
                    <p className="mt-0.5 text-xs opacity-65">
                      Strict convergent merge: all active branches share{' '}
                      <code className="font-mono">main</code> as base and merge together so no
                      branches ever become stale.
                    </p>
                  </div>

                  {details.activeBranches.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {details.canQuickPublish && (
                        <button
                          disabled={Boolean(busyAction)}
                          onClick={handleQuickPublish}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                            isDark
                              ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/60'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Quick Publish
                        </button>
                      )}
                      <button
                        disabled={Boolean(busyAction)}
                        onClick={handleStartVisualMerge}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-50"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        {details.activeBranches.length === 1
                          ? 'Review & Merge into Main →'
                          : `Review & Merge All (${details.activeBranches.length} branches) →`}
                      </button>
                    </div>
                  )}
                </div>

                {details.activeBranches.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-current/15 p-6 text-center text-xs opacity-65">
                    All branches are synced with <code className="font-mono">main</code>. Open
                    MuseScore Studio and press <kbd className="rounded border px-1">Ctrl+S</kbd> to
                    save edits onto <code className="font-mono">{details.currentBranch}</code>.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {details.activeBranches.map((br, idx) => {
                      const accent = getBranchAccent(idx);
                      return (
                        <div
                          key={br.name}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                            isDark
                              ? 'border-stone-800 bg-stone-900/60'
                              : 'border-stone-200 bg-white'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`h-2.5 w-2.5 rounded-full ${accent.dot}`} />
                              <span className="text-sm font-semibold">{br.label}</span>
                              <code className="font-mono text-[11px] opacity-60">{br.name}</code>
                              <span className="rounded-full bg-current/10 px-2 py-0.5 font-mono text-[10px]">
                                +{br.aheadOfMain} save{br.aheadOfMain === 1 ? '' : 's'}
                              </span>
                              <span className="text-[11px] opacity-55">
                                {formatRelativeTime(br.lastCommitAt)}
                              </span>
                            </div>

                            {br.changeSummaries.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {br.changeSummaries.slice(0, 6).map((pill) => (
                                  <span
                                    key={pill}
                                    className={`rounded-md border px-2 py-0.5 text-[11px] ${
                                      isDark
                                        ? 'border-stone-700 bg-stone-800 text-stone-300'
                                        : 'border-stone-200 bg-[#f8f4e8] text-stone-700'
                                    }`}
                                  >
                                    {pill}
                                  </span>
                                ))}
                                {br.changeSummaries.length > 6 && (
                                  <span className="text-[11px] opacity-55">
                                    +{br.changeSummaries.length - 6} more
                                  </span>
                                )}
                              </div>
                            ) : (
                              <p className="truncate text-xs opacity-60">{br.lastCommitMessage}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {confirmDiscard === br.name ? (
                              <>
                                <button
                                  onClick={() => handleDiscardBranch(br.name)}
                                  className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                                >
                                  Confirm Discard
                                </button>
                                <button
                                  onClick={() => setConfirmDiscard(null)}
                                  className="rounded-md border border-current/20 px-2 py-1 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setConfirmDiscard(br.name)}
                                title="Discard this branch's unmerged edits"
                                className="rounded-md border border-current/15 px-2.5 py-1 text-[11px] opacity-70 transition hover:border-rose-400 hover:text-rose-600 hover:opacity-100"
                              >
                                Discard
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Published Main History */}
              <section
                className={`rounded-2xl border p-5 ${
                  isDark
                    ? 'border-stone-800 bg-[#1e1d1a]'
                    : 'border-stone-300/80 bg-[#fcfbf7] shadow-2xs'
                }`}
              >
                <div className="mb-3 flex items-center gap-2">
                  <Clock className="h-4 w-4 opacity-60" />
                  <h3 className="font-serif text-base font-semibold">Published Main History</h3>
                </div>
                <div className="space-y-2">
                  {details.mainHistory.map((c) => (
                    <div
                      key={c.hash}
                      className="flex items-center justify-between gap-4 border-b border-current/5 pb-2 text-xs last:border-b-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <code className="shrink-0 font-mono text-[11px] opacity-55">{c.hash}</code>
                        <span className="truncate font-medium">{c.message}</span>
                      </div>
                      <span className="shrink-0 text-[11px] opacity-55">
                        {c.author} · {formatRelativeTime(c.date)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Modal: Create New Score Project */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateProject}
            className={`w-full max-w-md space-y-4 rounded-2xl border p-6 shadow-xl ${
              isDark
                ? 'border-stone-700 bg-[#1e1d1a] text-stone-100'
                : 'border-stone-300 bg-[#fcfbf7] text-stone-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold">New Score Project</h2>
              <button type="button" onClick={() => setShowCreateModal(false)}>
                <X className="h-4 w-4 opacity-60 hover:opacity-100" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium opacity-75">Project Name</label>
              <input
                required
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="e.g. Autumn String Quartet"
                className={`w-full rounded-lg border px-3 py-2 text-sm outline-none ${
                  isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-100'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium opacity-75">
                Path to existing <code className="font-mono">.mscz</code> file
              </label>
              <input
                required
                type="text"
                value={createSourcePath}
                onChange={(e) => setCreateSourcePath(e.target.value)}
                placeholder="C:\Users\...\MyScore.mscz"
                className={`w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none ${
                  isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-100'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-current/10 p-3 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={createOnGitHub}
                  disabled={!status?.ghAuthenticated}
                  onChange={(e) => setCreateOnGitHub(e.target.checked)}
                />
                <span>Create &amp; push GitHub repo via gh CLI</span>
              </label>
              {createOnGitHub && (
                <select
                  value={createVisibility}
                  onChange={(e) =>
                    setCreateVisibility(e.target.value === 'public' ? 'public' : 'private')
                  }
                  className={`rounded border px-2 py-0.5 text-xs ${
                    isDark ? 'border-stone-700 bg-stone-900' : 'border-stone-300 bg-white'
                  }`}
                >
                  <option value="private">Private</option>
                  <option value="public">Public</option>
                </select>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-current/20 px-3.5 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold ${
                  isDark
                    ? 'bg-stone-100 text-stone-950 hover:bg-white'
                    : 'bg-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Join Shared Score */}
      {showJoinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleJoinProject}
            className={`w-full max-w-md space-y-4 rounded-2xl border p-6 shadow-xl ${
              isDark
                ? 'border-stone-700 bg-[#1e1d1a] text-stone-100'
                : 'border-stone-300 bg-[#fcfbf7] text-stone-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold">Join Shared Score</h2>
              <button type="button" onClick={() => setShowJoinModal(false)}>
                <X className="h-4 w-4 opacity-60 hover:opacity-100" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium opacity-75">GitHub Repository URL</label>
              <input
                required
                type="text"
                value={joinUrl}
                onChange={(e) => setJoinUrl(e.target.value)}
                placeholder="https://github.com/user/my-quartet.git"
                className={`w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none ${
                  isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-100'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium opacity-75">Display Name (optional)</label>
              <input
                type="text"
                value={joinName}
                onChange={(e) => setJoinName(e.target.value)}
                placeholder="Auto-detected from repository name"
                className={`w-full rounded-lg border px-3 py-2 text-sm outline-none ${
                  isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-100'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="rounded-lg border border-current/20 px-3.5 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold ${
                  isDark
                    ? 'bg-stone-100 text-stone-950 hover:bg-white'
                    : 'bg-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                Clone &amp; Join
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
