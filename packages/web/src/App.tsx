import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  Eye,
  FileMusic,
  GitBranch,
  GitMerge,
  Layers,
  MapPin,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { ScoreSvg } from './components/ScoreSvg.tsx';
import { InteractiveScoreCanvas } from './components/InteractiveScoreCanvas.tsx';
import type { ConflictChoice, MergeConflict, MergeSessionState } from './types.ts';

export default function App() {
  const [state, setState] = useState<MergeSessionState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'side-by-side'>('canvas');
  const [contextBars, setContextBars] = useState<number>(0);
  const [showAutoMerged, setShowAutoMerged] = useState<boolean>(true);
  const [previewChoice, setPreviewChoice] = useState<ConflictChoice | null>(null);
  const [layoutRevision, setLayoutRevision] = useState<number>(0);
  const [showXml, setShowXml] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = (await res.json()) as MergeSessionState;
      setState(data);
      setSelectedId((prev) => prev ?? data.conflicts.find((c) => c.kind === 'measure')?.id ?? data.conflicts[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to merge server');
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const selectedConflict: MergeConflict | undefined = useMemo(
    () => state?.conflicts.find((c) => c.id === selectedId),
    [state, selectedId]
  );

  const resolvedCount = useMemo(() => {
    if (!state) return 0;
    return state.conflicts.filter((c) => Boolean(state.resolutions[c.id])).length;
  }, [state]);

  const allResolved = Boolean(state && resolvedCount === state.conflicts.length);

  function selectConflict(id: string | null) {
    setSelectedId(id);
    setPreviewChoice(null);
  }

  async function choose(conflictId: string, choice: ConflictChoice) {
    if (!state) return;
    setPreviewChoice(null);
    setError(null);

    try {
      const res = await fetch('/api/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolutions: { [conflictId]: choice } }),
      });
      if (!res.ok) throw new Error(`Failed to save resolution (${res.status})`);
      const data = await res.json();

      setState((prev) =>
        prev
          ? {
              ...prev,
              resolutions: data.resolutions,
              remainingConflicts: data.remainingConflicts,
              savedOutputPath: null,
            }
          : prev
      );
      // Increment revision AFTER server persists resolution so /api/layout never races
      setLayoutRevision((r) => r + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply conflict resolution');
    }
  }

  async function resetSession() {
    setResetting(true);
    setPreviewChoice(null);
    setError(null);
    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      if (!res.ok) throw new Error(`Reset failed (${res.status})`);
      const data = await res.json();
      setState((prev) =>
        prev
          ? {
              ...prev,
              resolutions: data.resolutions,
              remainingConflicts: data.remainingConflicts,
              savedOutputPath: null,
            }
          : prev
      );
      setLayoutRevision((r) => r + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset state');
    } finally {
      setResetting(false);
    }
  }

  async function finalizeMerge() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/finalize', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to export merged score');
      setState((prev) => (prev ? { ...prev, savedOutputPath: data.outputPath } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setSaving(false);
    }
  }

  if (error && !state) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <div className="max-w-md rounded-xl border border-rose-500/30 bg-rose-950/30 p-6 text-rose-200">
          <h1 className="text-lg font-semibold">Cannot reach MuseScore VCS server</h1>
          <p className="mt-2 text-sm text-rose-300/80">{error}</p>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        Loading merge session...
      </div>
    );
  }

  const currentChoice = selectedConflict ? state.resolutions[selectedConflict.id] : undefined;

  function formatConflictLabel(c: MergeConflict): string {
    if (c.kind === 'measure') return `${c.staffName} · m.${c.measureNumber}`;
    if (c.kind === 'text') {
      const style = c.textStyle ?? 'text';
      return `Score Text · ${style.charAt(0).toUpperCase() + style.slice(1)}`;
    }
    return `Metadata · ${c.metaKey}`;
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/90 px-6 py-3.5 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40">
            <GitMerge className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-white">
                {state.scoreName}
              </h1>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                {state.staves.length} staves · {state.measureCount} measures
              </span>
              {state.museScoreAvailable && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                  <Sparkles className="h-3 w-3" />
                  Local MuseScore 4 Engine
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-indigo-300">
                <GitBranch className="h-3 w-3" />
                {state.oursLabel}
              </span>
              <span>←</span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <GitBranch className="h-3 w-3" />
                {state.theirsLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
            <button
              onClick={() => setViewMode('canvas')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === 'canvas'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Full Score Overlay
            </button>
            <button
              onClick={() => setViewMode('side-by-side')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === 'side-by-side'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Side-by-Side Diff
            </button>
          </div>

          <button
            disabled={resetting}
            onClick={resetSession}
            title="Clear all conflict resolutions and reset score state for testing"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            Reset
          </button>

          <button
            disabled={!allResolved || saving}
            onClick={finalizeMerge}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              allResolved
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20'
                : 'cursor-not-allowed bg-slate-800 text-slate-500'
            }`}
          >
            <FileMusic className="h-4 w-4" />
            {saving ? 'Exporting...' : 'Finalize & Export .mscz'}
          </button>
        </div>
      </header>

      {state.savedOutputPath && (
        <div className="flex items-center justify-between border-b border-emerald-500/30 bg-emerald-950/50 px-6 py-2.5 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>
              Merged score exported! Open in MuseScore Studio:{' '}
              <code className="rounded bg-emerald-900/60 px-1.5 py-0.5 font-mono text-emerald-100">
                {state.savedOutputPath}
              </code>
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-950/50 px-6 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main Split Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <aside className="flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900/40">
          <div className="border-b border-slate-800 p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <span>Merge Progress</span>
              <span>
                {resolvedCount} / {state.conflicts.length} resolved
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{
                  width: `${
                    state.conflicts.length === 0
                      ? 100
                      : (resolvedCount / state.conflicts.length) * 100
                  }%`,
                }}
              />
            </div>

            {viewMode === 'canvas' && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-[11px] text-slate-400">
                <input
                  type="checkbox"
                  checked={showAutoMerged}
                  onChange={(e) => setShowAutoMerged(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-800 accent-emerald-500"
                />
                Highlight auto-merged measures (green)
              </label>
            )}
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-3">
            {/* Conflict Items */}
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-amber-400/90">
                Needs Resolution ({state.conflicts.length})
              </div>
              {state.conflicts.map((conflict) => {
                const choice = state.resolutions[conflict.id];
                const isSelected = selectedConflict?.id === conflict.id;
                return (
                  <button
                    key={conflict.id}
                    onClick={() => selectConflict(conflict.id)}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-500/70 bg-indigo-500/15'
                        : 'border-slate-800/80 bg-slate-900/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {formatConflictLabel(conflict)}
                      </span>
                      {choice ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            choice === 'ours'
                              ? 'bg-indigo-500/20 text-indigo-300'
                              : choice === 'theirs'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-700 text-slate-200'
                          }`}
                        >
                          {choice}
                        </span>
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-amber-400" />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-1 text-[11px] text-slate-400">
                      {conflict.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Auto-Merged Summary */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5 text-emerald-400" />
                Auto-Merged ({state.autoMerged.length})
              </div>
              <div className="space-y-1.5">
                {state.autoMerged.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-800/70 bg-slate-900/40 px-3 py-2 text-[11px]"
                  >
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                      <Check className="h-3 w-3" />
                      {item.kind === 'voice' ? 'Disjoint Voices' : item.source}
                    </span>
                    <p className="mt-0.5 text-slate-400">{item.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Center Workspace */}
        <main className="flex-1 overflow-y-auto p-6">
          {viewMode === 'canvas' ? (
            <div className="mx-auto max-w-5xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Full Score — Click Any Highlighted Measure to Resolve
                  </h2>
                  <p className="text-xs text-slate-400">
                    Amber boxes mark conflicting measures in full musical context. Click a region to
                    compare incoming changes and preview or accept them directly on the score.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/80" />
                    Conflict
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/60" />
                    Auto-merged / Theirs
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500/70" />
                    Ours
                  </span>
                </div>
              </div>

              <InteractiveScoreCanvas
                staves={state.staves}
                conflicts={state.conflicts}
                autoMerged={state.autoMerged}
                resolutions={state.resolutions}
                layoutRevision={layoutRevision}
                selectedConflictId={selectedConflict?.id ?? null}
                previewChoice={previewChoice}
                showAutoMerged={showAutoMerged}
                museScoreAvailable={state.museScoreAvailable}
                onSelectConflict={(id) => selectConflict(id)}
              />
            </div>
          ) : selectedConflict ? (
            /* Full Side-by-Side Diff Mode with configurable ±1/±2/±4 measure context */
            <div className="mx-auto max-w-5xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    {formatConflictLabel(selectedConflict)}
                  </h2>
                  <p className="text-xs text-slate-400">{selectedConflict.description}</p>
                </div>

                <div className="flex items-center gap-2">
                  {selectedConflict.kind === 'measure' && (
                    <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
                      {[0, 1, 2, 4].map((bars) => (
                        <button
                          key={bars}
                          onClick={() => setContextBars(bars)}
                          className={`rounded px-2.5 py-1 ${
                            contextBars === bars
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {bars === 0 ? 'Bar only' : `±${bars} bars`}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    onClick={() => setShowXml((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      showXml
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    {showXml ? 'Hide XML' : 'XML'}
                  </button>
                </div>
              </div>

              {selectedConflict.warnings.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div className="space-y-1">
                    {selectedConflict.warnings.map((w, idx) => (
                      <p key={idx}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* OURS */}
                <div
                  className={`flex flex-col rounded-xl border p-4 transition ${
                    currentChoice === 'ours'
                      ? 'border-indigo-400 bg-indigo-950/25 ring-2 ring-indigo-500/30'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                        Current (Ours)
                      </span>
                      <div className="text-sm font-medium text-white">{state.oursLabel}</div>
                    </div>
                    <button
                      onClick={() => choose(selectedConflict.id, 'ours')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                        currentChoice === 'ours'
                          ? 'bg-indigo-500 text-white'
                          : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500 hover:text-white'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {currentChoice === 'ours' ? 'Kept Ours' : 'Keep Current'}
                    </button>
                  </div>

                  {selectedConflict.kind === 'measure' ? (
                    <ScoreSvg
                      version="ours"
                      staffId={selectedConflict.staffId}
                      measureIndex={selectedConflict.measureIndex}
                      context={contextBars}
                      museScoreAvailable={state.museScoreAvailable}
                    />
                  ) : (
                    <div className="rounded-lg border border-slate-700 bg-slate-950 p-5 text-base font-semibold text-indigo-200">
                      {selectedConflict.oursSummary}
                    </div>
                  )}

                  <div className="mt-3 rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-300">
                    {selectedConflict.oursSummary}
                  </div>
                  {showXml && (
                    <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-400">
                      {selectedConflict.oursXml}
                    </pre>
                  )}
                </div>

                {/* THEIRS */}
                <div
                  className={`flex flex-col rounded-xl border p-4 transition ${
                    currentChoice === 'theirs'
                      ? 'border-emerald-400 bg-emerald-950/25 ring-2 ring-emerald-500/30'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                        Incoming (Theirs)
                      </span>
                      <div className="text-sm font-medium text-white">{state.theirsLabel}</div>
                    </div>
                    <button
                      onClick={() => choose(selectedConflict.id, 'theirs')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                        currentChoice === 'theirs'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500 hover:text-slate-950'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {currentChoice === 'theirs' ? 'Accepted Theirs' : 'Accept Incoming'}
                    </button>
                  </div>

                  {selectedConflict.kind === 'measure' ? (
                    <ScoreSvg
                      version="theirs"
                      staffId={selectedConflict.staffId}
                      measureIndex={selectedConflict.measureIndex}
                      context={contextBars}
                      museScoreAvailable={state.museScoreAvailable}
                    />
                  ) : (
                    <div className="rounded-lg border border-slate-700 bg-slate-950 p-5 text-base font-semibold text-emerald-200">
                      {selectedConflict.theirsSummary}
                    </div>
                  )}

                  <div className="mt-3 rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-300">
                    {selectedConflict.theirsSummary}
                  </div>
                  {showXml && (
                    <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-400">
                      {selectedConflict.theirsXml}
                    </pre>
                  )}
                </div>
              </div>

              {/* Base Ancestor */}
              <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Common Ancestor (Base)
                  </span>
                  <button
                    onClick={() => choose(selectedConflict.id, 'base')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      currentChoice === 'base'
                        ? 'bg-slate-200 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Revert to Base
                  </button>
                </div>
                <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-2">
                  {selectedConflict.kind === 'measure' ? (
                    <ScoreSvg
                      version="base"
                      staffId={selectedConflict.staffId}
                      measureIndex={selectedConflict.measureIndex}
                      context={contextBars}
                      museScoreAvailable={state.museScoreAvailable}
                    />
                  ) : (
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                      {selectedConflict.baseSummary}
                    </div>
                  )}
                  <div className="rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-400">
                    {selectedConflict.baseSummary}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </main>

        {/* Right Contextual Inspector Drawer (when in Full Score Overlay mode & a conflict is clicked) */}
        {viewMode === 'canvas' && selectedConflict && (
          <aside className="flex w-[420px] shrink-0 flex-col border-l border-slate-800 bg-slate-900/90">
            <div className="flex items-start justify-between border-b border-slate-800 p-4">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                  Selected Conflict
                </span>
                <h3 className="text-sm font-semibold text-white">
                  {formatConflictLabel(selectedConflict)}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {selectedConflict.description}
                </p>
              </div>
              <button
                onClick={() => selectConflict(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Close inspector"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {/* Live In-Place Full-Score Preview Toggle */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                  <Eye className="h-3.5 w-3.5 text-indigo-400" />
                  Preview live in full score on the left:
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {(['ours', 'theirs', 'base'] as ConflictChoice[]).map((opt) => (
                    <button
                      key={opt}
                      onClick={() => setPreviewChoice((cur) => (cur === opt ? null : opt))}
                      className={`rounded-md py-1 font-medium capitalize transition ${
                        previewChoice === opt
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {opt === 'theirs' ? 'Incoming' : opt === 'ours' ? 'Current' : 'Base'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Proposed Incoming (Theirs) */}
              <div
                className={`rounded-xl border p-3 ${
                  currentChoice === 'theirs'
                    ? 'border-emerald-400 bg-emerald-950/30'
                    : 'border-emerald-500/30 bg-slate-950/60'
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                      Proposed Incoming
                    </div>
                    <div className="text-xs font-medium text-white">{state.theirsLabel}</div>
                  </div>
                  <button
                    onClick={() => choose(selectedConflict.id, 'theirs')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      currentChoice === 'theirs'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500 hover:text-slate-950'
                    }`}
                  >
                    {currentChoice === 'theirs' ? 'Accepted ✓' : 'Accept Incoming'}
                  </button>
                </div>

                {selectedConflict.kind === 'measure' ? (
                  <ScoreSvg
                    version="theirs"
                    staffId={selectedConflict.staffId}
                    measureIndex={selectedConflict.measureIndex}
                    context={0}
                    museScoreAvailable={state.museScoreAvailable}
                  />
                ) : (
                  <div className="rounded bg-slate-900 p-3 text-sm font-semibold text-emerald-200">
                    {selectedConflict.theirsSummary}
                  </div>
                )}
                <div className="mt-2 rounded bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                  {selectedConflict.theirsSummary}
                </div>
              </div>

              {/* Current (Ours) */}
              <div
                className={`rounded-xl border p-3 ${
                  currentChoice === 'ours'
                    ? 'border-indigo-400 bg-indigo-950/30'
                    : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-400">
                      Current Branch
                    </div>
                    <div className="text-xs font-medium text-white">{state.oursLabel}</div>
                  </div>
                  <button
                    onClick={() => choose(selectedConflict.id, 'ours')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      currentChoice === 'ours'
                        ? 'bg-indigo-500 text-white'
                        : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500 hover:text-white'
                    }`}
                  >
                    {currentChoice === 'ours' ? 'Kept Current ✓' : 'Keep Current'}
                  </button>
                </div>

                {selectedConflict.kind === 'measure' ? (
                  <ScoreSvg
                    version="ours"
                    staffId={selectedConflict.staffId}
                    measureIndex={selectedConflict.measureIndex}
                    context={0}
                    museScoreAvailable={state.museScoreAvailable}
                  />
                ) : (
                  <div className="rounded bg-slate-900 p-3 text-sm font-semibold text-indigo-200">
                    {selectedConflict.oursSummary}
                  </div>
                )}
                <div className="mt-2 rounded bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                  {selectedConflict.oursSummary}
                </div>
              </div>

              {/* Base Ancestor */}
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Original Base
                  </span>
                  <button
                    onClick={() => choose(selectedConflict.id, 'base')}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${
                      currentChoice === 'base'
                        ? 'bg-slate-200 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {currentChoice === 'base' ? 'Reverted ✓' : 'Revert to Base'}
                  </button>
                </div>
                <div className="rounded bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                  {selectedConflict.baseSummary}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
