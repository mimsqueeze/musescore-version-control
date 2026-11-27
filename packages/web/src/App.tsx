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

const PAPER_PRESETS = [
  { id: 'parchment', label: 'Warm Paper', color: '#f8f4e8' },
  { id: 'cream', label: 'Antique Cream', color: '#f3ebd8' },
  { id: 'white', label: 'Pure White', color: '#ffffff' },
] as const;

export default function App() {
  const [state, setState] = useState<MergeSessionState | null>(null);
  const [bundle, setBundle] = useState<LayoutsBundle | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'side-by-side'>('canvas');
  const [paperColor, setPaperColor] = useState<string>('#f8f4e8');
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
      <div className="flex min-h-screen items-center justify-center bg-[#efeae0] p-8">
        <div className="max-w-md rounded-xl border border-rose-300 bg-white p-6 text-rose-900 shadow-sm">
          <h1 className="font-serif text-lg font-semibold">Cannot reach MuseScore VCS server</h1>
          <p className="mt-2 text-sm text-rose-700">{error}</p>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#efeae0] text-sm text-stone-500">
        Loading score review session...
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
        activeCard: 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/25',
        idleCard: 'border-stone-200 bg-white hover:border-indigo-300',
        eyebrowColor: 'text-indigo-700',
        btnActive: 'bg-indigo-700 text-white shadow-xs',
        btnIdle: 'bg-indigo-50 text-indigo-800 hover:bg-indigo-700 hover:text-white',
        textValueColor: 'text-indigo-950',
      };
    }
    if (opt === 'theirs') {
      return {
        eyebrow: state!.theirsLabel,
        actionLabel: 'Accept',
        selectedLabel: 'Accepted ✓',
        summary: c.theirsSummary,
        xml: c.theirsXml,
        activeCard: 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/25',
        idleCard: 'border-stone-200 bg-white hover:border-teal-300',
        eyebrowColor: 'text-teal-700',
        btnActive: 'bg-teal-700 text-white shadow-xs',
        btnIdle: 'bg-teal-50 text-teal-800 hover:bg-teal-700 hover:text-white',
        textValueColor: 'text-teal-950',
      };
    }
    return {
      eyebrow: 'Base (Original Source of Truth)',
      actionLabel: 'Keep Base',
      selectedLabel: 'Kept Base ✓',
      summary: c.baseSummary,
      xml: c.baseXml,
      activeCard: 'border-stone-500 bg-stone-100/90 ring-1 ring-stone-500/20',
      idleCard: 'border-stone-200 bg-white hover:border-stone-300',
      eyebrowColor: 'text-stone-500',
      btnActive: 'bg-stone-800 text-white shadow-xs',
      btnIdle: 'bg-stone-100 text-stone-700 hover:bg-stone-800 hover:text-white',
      textValueColor: 'text-stone-800',
    };
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#efeae0] text-stone-900">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-300/75 bg-[#fcfbf7]/95 px-6 py-3 backdrop-blur">
        <div className="flex items-center gap-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300/80 bg-[#f8f4e8] text-stone-800 shadow-2xs">
            <GitMerge className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-serif text-lg font-semibold tracking-tight text-stone-900">
                {state.scoreName}
              </h1>
              <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
                {state.staves.length} staves · {state.measureCount} measures
              </span>
              {bundle ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
                  <Zap className="h-3 w-3 text-emerald-600" />
                  Instant Preview
                </span>
              ) : (
                state.museScoreAvailable && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                    <Sparkles className="h-3 w-3" />
                    Warming MuseScore 4...
                  </span>
                )
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
              <span className="inline-flex items-center gap-1 font-medium text-indigo-700">
                <GitBranch className="h-3 w-3" />
                {state.oursLabel}
              </span>
              <span className="text-stone-400">+</span>
              <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                <GitBranch className="h-3 w-3" />
                {state.theirsLabel}
              </span>
              <span className="text-stone-400">→ Base</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Segmented View Toggle */}
          <div className="flex rounded-lg border border-stone-200 bg-stone-100/80 p-0.5 text-xs">
            <button
              onClick={() => setViewMode('canvas')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === 'canvas'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Full Score
            </button>
            <button
              onClick={() => setViewMode('side-by-side')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === 'side-by-side'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 hover:text-stone-950 disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            Reset
          </button>

          <button
            disabled={!allResolved || saving}
            onClick={finalizeMerge}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              allResolved
                ? 'bg-stone-900 text-[#fcfbf7] shadow-sm hover:bg-stone-800'
                : 'cursor-not-allowed border border-stone-200 bg-stone-100 text-stone-400'
            }`}
          >
            <FileMusic className="h-3.5 w-3.5" />
            {saving ? 'Exporting...' : 'Export .mscz'}
          </button>
        </div>
      </header>

      {state.savedOutputPath && (
        <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-6 py-2.5 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              Merged score exported! Open in MuseScore Studio:{' '}
              <code className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-emerald-950">
                {state.savedOutputPath}
              </code>
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="border-b border-rose-200 bg-rose-50 px-6 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Main Split Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <aside className="flex w-72 shrink-0 flex-col border-r border-stone-300/75 bg-[#faf8f3]">
          <div className="border-b border-stone-200/90 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
              <span>Review Checklist</span>
              <span className="font-mono text-[11px] font-medium text-stone-500">
                {resolvedCount}/{state.conflicts.length}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{
                  width: `${
                    state.conflicts.length === 0
                      ? 100
                      : (resolvedCount / state.conflicts.length) * 100
                  }%`,
                }}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
              Review each edit against Base before exporting.
            </p>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {state.conflicts.map((conflict) => {
              const choice = state.resolutions[conflict.id];
              const isSelected = selectedConflict?.id === conflict.id;

              const typeBadge =
                conflict.changeType === 'conflict'
                  ? { text: '3-Way', cls: 'bg-amber-100 text-amber-900 border-amber-200' }
                  : conflict.changeType === 'ours-only'
                    ? { text: 'Ours', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' }
                    : conflict.changeType === 'theirs-only'
                      ? { text: 'Theirs', cls: 'bg-teal-50 text-teal-800 border-teal-200' }
                      : { text: 'Same', cls: 'bg-purple-50 text-purple-800 border-purple-200' };

              return (
                <button
                  key={conflict.id}
                  onClick={() => selectConflict(conflict.id)}
                  className={`w-full rounded-lg border p-3 text-left transition ${
                    isSelected
                      ? 'border-stone-900/70 bg-white shadow-xs'
                      : 'border-stone-200/90 bg-[#fcfbf7] hover:border-stone-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-stone-900">
                      {formatConflictLabel(conflict)}
                    </span>
                    {choice ? (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          choice === 'ours'
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                            : choice === 'theirs'
                              ? 'border-teal-200 bg-teal-50 text-teal-800'
                              : 'border-stone-300 bg-stone-100 text-stone-700'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" />
                        {choice}
                      </span>
                    ) : (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${typeBadge.cls}`}
                      >
                        {typeBadge.text}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-1 text-[11px] text-stone-500">
                    {conflict.description}
                  </p>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Manuscript Desk */}
        <main className="flex-1 overflow-y-auto px-8 py-6">
          {viewMode === 'canvas' ? (
            <div className="mx-auto max-w-5xl space-y-4">
              {/* Compact Legend + Paper Tint Picker */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-amber-600" />
                    3-Way Conflict
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-indigo-700" />
                    Ours Only
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-700" />
                    Theirs Only
                  </span>
                </div>

                {/* Paper Color Swatches (defaults to #f8f4e8 from musescore-template) */}
                <div className="flex items-center gap-2 rounded-full border border-stone-300/80 bg-[#fcfbf7] px-3 py-1 text-[11px] text-stone-600">
                  <span>Paper</span>
                  <div className="flex items-center gap-1.5">
                    {PAPER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => setPaperColor(preset.color)}
                        title={`${preset.label} (${preset.color})`}
                        className={`h-4 w-4 rounded-full border transition ${
                          paperColor === preset.color
                            ? 'scale-110 border-stone-900 ring-2 ring-stone-900/20'
                            : 'border-stone-400/70 hover:scale-105'
                        }`}
                        style={{ backgroundColor: preset.color }}
                      />
                    ))}
                  </div>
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
                paperColor={paperColor}
                museScoreAvailable={state.museScoreAvailable}
                onSelectConflict={(id) => selectConflict(id)}
              />
            </div>
          ) : selectedConflict ? (
            /* Side-by-Side Comparison View */
            <div className="mx-auto max-w-6xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-stone-900">
                    {formatConflictLabel(selectedConflict)}
                  </h2>
                  <p className="text-xs text-stone-500">{selectedConflict.description}</p>
                </div>

                <button
                  onClick={() => setShowXml((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    showXml
                      ? 'border-stone-800 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showXml ? 'Hide XML' : 'Inspect XML'}
                </button>
              </div>

              {selectedConflict.warnings.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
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
                      className={`flex flex-col rounded-xl border p-4 shadow-2xs transition ${
                        isChosen ? meta.activeCard : meta.idleCard
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div>
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider ${meta.eyebrowColor}`}
                          >
                            {opt === 'base' ? 'Base' : opt === 'ours' ? 'Ours' : 'Theirs'}
                          </span>
                          <div className="text-sm font-semibold text-stone-900">{meta.eyebrow}</div>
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
                          paperColor={paperColor}
                        />
                      ) : (
                        <div
                          className={`rounded-lg border border-stone-200 p-5 font-serif text-lg font-semibold ${meta.textValueColor}`}
                          style={{ backgroundColor: paperColor }}
                        >
                          {meta.summary}
                        </div>
                      )}

                      <div className="mt-3 rounded-lg border border-stone-200/80 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-600">
                        {meta.summary}
                      </div>
                      {showXml && (
                        <pre className="mt-3 max-h-48 overflow-auto rounded-lg border border-stone-200 bg-stone-100 p-3 font-mono text-[11px] text-stone-700">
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

        {/* Right Contextual Inspector Drawer */}
        {viewMode === 'canvas' && selectedConflict && (
          <aside className="flex w-[410px] shrink-0 flex-col border-l border-stone-300/75 bg-[#fcfbf7]">
            <div className="flex items-start justify-between border-b border-stone-200/90 p-4">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                  {selectedConflict.changeType === 'conflict'
                    ? '3-Way Choice'
                    : 'Proposed Change'}
                </span>
                <h3 className="font-serif text-base font-semibold text-stone-900">
                  {formatConflictLabel(selectedConflict)}
                </h3>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {selectedConflict.description}
                </p>
              </div>
              <button
                onClick={() => selectConflict(null)}
                className="rounded-md p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-800"
                title="Close inspector"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
              {selectedConflict.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <div>{selectedConflict.warnings.join(' ')}</div>
                </div>
              )}

              {/* Live In-Place Full-Score Preview Toggle */}
              <div className="rounded-lg border border-stone-200 bg-[#f6f3eb] p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-stone-600">
                  <Eye className="h-3.5 w-3.5 text-stone-500" />
                  Preview in place on full score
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
                      className={`truncate rounded-md border px-2 py-1 font-medium transition ${
                        previewChoice === opt
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-400'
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

              {/* Option Cards */}
              {getAvailableOptions(selectedConflict).map((opt) => {
                const meta = optionMeta(opt, selectedConflict);
                const isChosen = currentChoice === opt;
                return (
                  <div
                    key={opt}
                    className={`rounded-xl border p-3.5 transition ${
                      isChosen ? meta.activeCard : meta.idleCard
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`text-[10px] font-semibold uppercase tracking-wider ${meta.eyebrowColor}`}
                        >
                          {opt === 'base'
                            ? 'Source of Truth'
                            : opt === 'ours'
                              ? 'Ours'
                              : 'Theirs'}
                        </div>
                        <div className="truncate text-xs font-semibold text-stone-900">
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
                        paperColor={paperColor}
                      />
                    ) : (
                      <div
                        className={`rounded-lg border border-stone-200 p-3.5 font-serif text-base font-semibold ${meta.textValueColor}`}
                        style={{ backgroundColor: paperColor }}
                      >
                        {meta.summary}
                      </div>
                    )}
                    <div className="mt-2 rounded-md border border-stone-200/70 bg-stone-50 px-2.5 py-1.5 font-mono text-[11px] text-stone-600">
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
