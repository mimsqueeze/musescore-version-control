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
  MapPin,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { InteractiveScoreCanvas } from './components/InteractiveScoreCanvas.tsx';
import { MeasureCropSvg } from './components/MeasureCropSvg.tsx';
import type {
  ConflictChoice,
  LayoutsBundle,
  MergeConflict,
  MergeSessionState,
} from './types.ts';

export default function App() {
  const [state, setState] = useState<MergeSessionState | null>(null);
  const [bundle, setBundle] = useState<LayoutsBundle | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'side-by-side'>('canvas');
  const [previewChoice, setPreviewChoice] = useState<ConflictChoice | null>(null);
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
      setSelectedId((prev) => prev ?? data.conflicts[0]?.id ?? null);

      if (data.museScoreAvailable) {
        fetch('/api/layouts-bundle')
          .then(async (r) => {
            if (!r.ok) {
              const b = await r.json().catch(() => ({}));
              throw new Error(b.error ?? `Bundle load failed (${r.status})`);
            }
            return (await r.json()) as LayoutsBundle;
          })
          .then((b) => setBundle(b))
          .catch((e) =>
            setBundleError(e instanceof Error ? e.message : 'Failed to load layouts')
          );
      }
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

  const staffIndexById = useMemo(
    () => new Map((state?.staves ?? []).map((s, idx) => [s.id, idx])),
    [state]
  );

  function selectConflict(id: string | null) {
    setSelectedId(id);
    setPreviewChoice(null);
  }

  async function choose(conflictId: string, choice: ConflictChoice) {
    if (!state) return;
    // Update UI instantaneously (0ms SVG composite!), then persist to server in background
    setPreviewChoice(null);
    setError(null);
    const nextResolutions = { ...state.resolutions, [conflictId]: choice };
    setState({
      ...state,
      resolutions: nextResolutions,
      remainingConflicts: state.conflicts.filter((c) => !nextResolutions[c.id]).length,
      savedOutputPath: null,
    });

    try {
      const res = await fetch('/api/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolutions: { [conflictId]: choice } }),
      });
      if (!res.ok) throw new Error(`Failed to save resolution (${res.status})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save resolution');
    }
  }

  async function resetSession() {
    if (!state) return;
    setResetting(true);
    setPreviewChoice(null);
    setError(null);
    // Instant 0ms visual reset back to Base
    setState({
      ...state,
      resolutions: {},
      remainingConflicts: state.conflicts.length,
      savedOutputPath: null,
    });

    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      if (!res.ok) throw new Error(`Reset failed (${res.status})`);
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

  function getAvailableOptions(c: MergeConflict): ConflictChoice[] {
    if (c.changeType === 'ours-only') return ['ours', 'base'];
    if (c.changeType === 'theirs-only') return ['theirs', 'base'];
    if (c.changeType === 'both-identical') return ['ours', 'base'];
    return ['ours', 'theirs', 'base'];
  }

  function optionMeta(opt: ConflictChoice, c: MergeConflict) {
    if (opt === 'ours') {
      return {
        eyebrow:
          c.changeType === 'both-identical' ? 'Proposed (Both Branches)' : state!.oursLabel,
        actionLabel: 'Accept',
        selectedLabel: 'Accepted ✓',
        summary: c.oursSummary,
        xml: c.oursXml,
        accentBorder: 'border-indigo-400 bg-indigo-950/30',
        idleBorder: 'border-indigo-500/30 bg-slate-950/60',
        eyebrowColor: 'text-indigo-400',
        btnActive: 'bg-indigo-500 text-white',
        btnIdle: 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500 hover:text-white',
        textValueColor: 'text-indigo-200',
      };
    }
    if (opt === 'theirs') {
      return {
        eyebrow: state!.theirsLabel,
        actionLabel: 'Accept',
        selectedLabel: 'Accepted ✓',
        summary: c.theirsSummary,
        xml: c.theirsXml,
        accentBorder: 'border-emerald-400 bg-emerald-950/30',
        idleBorder: 'border-emerald-500/30 bg-slate-950/60',
        eyebrowColor: 'text-emerald-400',
        btnActive: 'bg-emerald-500 text-slate-950',
        btnIdle: 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500 hover:text-slate-950',
        textValueColor: 'text-emerald-200',
      };
    }
    return {
      eyebrow: 'Base (Original Source of Truth)',
      actionLabel: 'Keep Base',
      selectedLabel: 'Kept Base ✓',
      summary: c.baseSummary,
      xml: c.baseXml,
      accentBorder: 'border-slate-300 bg-slate-800/40',
      idleBorder: 'border-slate-800 bg-slate-950/50',
      eyebrowColor: 'text-slate-400',
      btnActive: 'bg-slate-200 text-slate-950',
      btnIdle: 'bg-slate-800 text-slate-300 hover:bg-slate-700',
      textValueColor: 'text-slate-200',
    };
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
              {bundle ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                  <Zap className="h-3 w-3" />
                  Instant SVG Compositing Ready
                </span>
              ) : (
                state.museScoreAvailable && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-300 ring-1 ring-indigo-500/30">
                    <Sparkles className="h-3 w-3" />
                    Warming MuseScore 4...
                  </span>
                )
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
              <span className="text-slate-500">Manual Review:</span>
              <span className="inline-flex items-center gap-1 text-indigo-300">
                <GitBranch className="h-3 w-3" />
                {state.oursLabel}
              </span>
              <span>+</span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <GitBranch className="h-3 w-3" />
                {state.theirsLabel}
              </span>
              <span>→ Base</span>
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
              Side-by-Side
            </button>
          </div>

          <button
            disabled={resetting}
            onClick={resetSession}
            title="Clear all review choices and reset score back to Base"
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
              <span>Manual Review Progress</span>
              <span>
                {resolvedCount} / {state.conflicts.length} reviewed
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
            <p className="mt-2 text-[11px] text-slate-400">
              Every change requires manual approval against Base—nothing is auto-merged.
            </p>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {state.conflicts.map((conflict) => {
              const choice = state.resolutions[conflict.id];
              const isSelected = selectedConflict?.id === conflict.id;

              const typeBadge =
                conflict.changeType === 'conflict'
                  ? { text: '3-Way', cls: 'bg-amber-500/20 text-amber-300' }
                  : conflict.changeType === 'ours-only'
                    ? { text: 'Ours', cls: 'bg-indigo-500/20 text-indigo-300' }
                    : conflict.changeType === 'theirs-only'
                      ? { text: 'Theirs', cls: 'bg-teal-500/20 text-teal-300' }
                      : { text: 'Same', cls: 'bg-purple-500/20 text-purple-300' };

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
                        className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          choice === 'ours'
                            ? 'bg-indigo-500/20 text-indigo-300'
                            : choice === 'theirs'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-700 text-slate-200'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" />
                        {choice}
                      </span>
                    ) : (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${typeBadge.cls}`}
                      >
                        {typeBadge.text}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-1 text-[11px] text-slate-400">
                    {conflict.description}
                  </p>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Workspace */}
        <main className="flex-1 overflow-y-auto p-6">
          {viewMode === 'canvas' ? (
            <div className="mx-auto max-w-5xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Full Score (Starts from Base) — Click Any Highlighted Region to Review
                  </h2>
                  <p className="text-xs text-slate-400">
                    Review each proposed edit in full musical context. Previews and accepts patch
                    live on the score in 0ms.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/80" />
                    3-Way Conflict
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500/80" />
                    Ours Only
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-teal-500/80" />
                    Theirs Only
                  </span>
                </div>
              </div>

              <InteractiveScoreCanvas
                bundle={bundle}
                bundleError={bundleError}
                staves={state.staves}
                conflicts={state.conflicts}
                resolutions={state.resolutions}
                selectedConflictId={selectedConflict?.id ?? null}
                previewChoice={previewChoice}
                museScoreAvailable={state.museScoreAvailable}
                onSelectConflict={(id) => selectConflict(id)}
              />
            </div>
          ) : selectedConflict ? (
            /* Side-by-Side Comparison View */
            <div className="mx-auto max-w-6xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    {formatConflictLabel(selectedConflict)}
                  </h2>
                  <p className="text-xs text-slate-400">{selectedConflict.description}</p>
                </div>

                <button
                  onClick={() => setShowXml((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    showXml
                      ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showXml ? 'Hide XML' : 'Inspect XML'}
                </button>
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

              <div
                className={`grid grid-cols-1 gap-5 ${
                  getAvailableOptions(selectedConflict).length === 3
                    ? 'lg:grid-cols-3'
                    : 'lg:grid-cols-2'
                }`}
              >
                {getAvailableOptions(selectedConflict).map((opt) => {
                  const meta = optionMeta(opt, selectedConflict);
                  const isChosen = currentChoice === opt;
                  return (
                    <div
                      key={opt}
                      className={`flex flex-col rounded-xl border p-4 transition ${
                        isChosen ? `${meta.accentBorder} ring-2 ring-white/20` : meta.idleBorder
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div>
                          <span
                            className={`text-[11px] font-semibold uppercase tracking-wider ${meta.eyebrowColor}`}
                          >
                            {opt === 'base' ? 'Base' : opt === 'ours' ? 'Ours' : 'Theirs'}
                          </span>
                          <div className="text-sm font-medium text-white">{meta.eyebrow}</div>
                        </div>
                        <button
                          onClick={() => choose(selectedConflict.id, opt)}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            isChosen ? meta.btnActive : meta.btnIdle
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {isChosen ? meta.selectedLabel : meta.actionLabel}
                        </button>
                      </div>

                      {selectedConflict.kind === 'measure' ? (
                        <MeasureCropSvg
                          layout={bundle ? bundle[opt] : null}
                          staffIndex={staffIndexById.get(selectedConflict.staffId ?? '') ?? 0}
                          measureIndex={selectedConflict.measureIndex ?? 0}
                        />
                      ) : (
                        <div
                          className={`rounded-lg border border-slate-700 bg-slate-950 p-5 text-base font-semibold ${meta.textValueColor}`}
                        >
                          {meta.summary}
                        </div>
                      )}

                      <div className="mt-3 rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-300">
                        {meta.summary}
                      </div>
                      {showXml && (
                        <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-400">
                          {meta.xml}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </main>

        {/* Right Contextual Inspector Drawer (Full Score Overlay mode) */}
        {viewMode === 'canvas' && selectedConflict && (
          <aside className="flex w-[420px] shrink-0 flex-col border-l border-slate-800 bg-slate-900/90">
            <div className="flex items-start justify-between border-b border-slate-800 p-4">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                  {selectedConflict.changeType === 'conflict'
                    ? '3-Way Conflict (Choose Base, Ours, or Theirs)'
                    : 'Proposed Change (Review Against Base)'}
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
              {selectedConflict.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 p-2.5 text-[11px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <div>{selectedConflict.warnings.join(' ')}</div>
                </div>
              )}

              {/* Live In-Place Full-Score Preview Toggle (0ms instant!) */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                  <Eye className="h-3.5 w-3.5 text-indigo-400" />
                  Instant preview in full score on the left:
                </div>
                <div
                  className={`grid gap-1.5 text-[11px] ${
                    getAvailableOptions(selectedConflict).length === 3
                      ? 'grid-cols-3'
                      : 'grid-cols-2'
                  }`}
                >
                  {getAvailableOptions(selectedConflict).map((opt) => (
                    <button
                      key={opt}
                      onClick={() => setPreviewChoice((cur) => (cur === opt ? null : opt))}
                      className={`truncate rounded-md px-2 py-1 font-medium transition ${
                        previewChoice === opt
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {opt === 'base'
                        ? 'Base'
                        : opt === 'ours'
                          ? state.oursLabel
                          : state.theirsLabel}
                    </button>
                  ))}
                </div>
              </div>

              {/* Render Option Cards (2 cards for 1-sided changes, 3 cards for 3-way conflicts) */}
              {getAvailableOptions(selectedConflict).map((opt) => {
                const meta = optionMeta(opt, selectedConflict);
                const isChosen = currentChoice === opt;
                return (
                  <div
                    key={opt}
                    className={`rounded-xl border p-3 transition ${
                      isChosen ? meta.accentBorder : meta.idleBorder
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`text-[10px] font-semibold uppercase tracking-wider ${meta.eyebrowColor}`}
                        >
                          {opt === 'base'
                            ? 'Source of Truth (Base)'
                            : opt === 'ours'
                              ? 'Ours'
                              : 'Theirs'}
                        </div>
                        <div className="truncate text-xs font-medium text-white">
                          {meta.eyebrow}
                        </div>
                      </div>
                      <button
                        onClick={() => choose(selectedConflict.id, opt)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          isChosen ? meta.btnActive : meta.btnIdle
                        }`}
                      >
                        {isChosen ? meta.selectedLabel : meta.actionLabel}
                      </button>
                    </div>

                    {selectedConflict.kind === 'measure' ? (
                      <MeasureCropSvg
                        layout={bundle ? bundle[opt] : null}
                        staffIndex={staffIndexById.get(selectedConflict.staffId ?? '') ?? 0}
                        measureIndex={selectedConflict.measureIndex ?? 0}
                      />
                    ) : (
                      <div
                        className={`rounded bg-slate-900 p-3 text-sm font-semibold ${meta.textValueColor}`}
                      >
                        {meta.summary}
                      </div>
                    )}
                    <div className="mt-2 rounded bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                      {meta.summary}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
