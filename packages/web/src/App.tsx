import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Eye,
  FileMusic,
  GitBranch,
  GitMerge,
  Layers,
  Sparkles,
} from 'lucide-react';
import { ScoreSvg } from './components/ScoreSvg.tsx';
import type { ConflictChoice, MergeConflict, MergeSessionState } from './types.ts';

export default function App() {
  const [state, setState] = useState<MergeSessionState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'resolve' | 'preview'>('resolve');
  const [contextBars, setContextBars] = useState<number>(0);
  const [showXml, setShowXml] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = (await res.json()) as MergeSessionState;
      setState(data);
      setSelectedId((prev) => prev ?? data.conflicts[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to merge server');
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const selectedConflict: MergeConflict | undefined = useMemo(
    () => state?.conflicts.find((c) => c.id === selectedId) ?? state?.conflicts[0],
    [state, selectedId]
  );

  const resolvedCount = useMemo(() => {
    if (!state) return 0;
    return state.conflicts.filter((c) => Boolean(state.resolutions[c.id])).length;
  }, [state]);

  const allResolved = Boolean(state && resolvedCount === state.conflicts.length);

  async function choose(conflictId: string, choice: ConflictChoice) {
    if (!state) return;
    const nextResolutions = { ...state.resolutions, [conflictId]: choice };
    setState({
      ...state,
      resolutions: nextResolutions,
      remainingConflicts: state.conflicts.filter((c) => !nextResolutions[c.id]).length,
    });

    await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolutions: { [conflictId]: choice } }),
    });

    // Advance automatically to next unresolved conflict if available
    const nextUnresolved = state.conflicts.find(
      (c) => c.id !== conflictId && !nextResolutions[c.id]
    );
    if (nextUnresolved) {
      setSelectedId(nextUnresolved.id);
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

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/80 px-6 py-3.5 backdrop-blur">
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
                  Live MuseScore 4 Engraving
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
              onClick={() => setActiveTab('resolve')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === 'resolve'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Resolve Conflicts ({resolvedCount}/{state.conflicts.length})
            </button>
            <button
              onClick={() => setActiveTab('preview')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === 'preview'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Full Merged Preview
            </button>
          </div>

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
              Merged score exported cleanly! Open in MuseScore Studio:{' '}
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

      {/* Main Split View */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <aside className="flex w-80 shrink-0 flex-col border-r border-slate-800 bg-slate-900/40">
          <div className="border-b border-slate-800 p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <span>Conflicts</span>
              <span>
                {resolvedCount} of {state.conflicts.length} resolved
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
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-6">
            {/* Conflict Items */}
            <div className="space-y-1.5">
              {state.conflicts.map((conflict) => {
                const choice = state.resolutions[conflict.id];
                const isSelected = selectedConflict?.id === conflict.id && activeTab === 'resolve';
                return (
                  <button
                    key={conflict.id}
                    onClick={() => {
                      setSelectedId(conflict.id);
                      setActiveTab('resolve');
                    }}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-500/60 bg-indigo-500/10'
                        : 'border-slate-800/80 bg-slate-900/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {conflict.kind === 'measure'
                          ? `${conflict.staffName} · m.${conflict.measureNumber}`
                          : `Metadata · ${conflict.metaKey}`}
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                        <Check className="h-3 w-3" />
                        {item.kind === 'voice' ? 'Disjoint Voices' : item.source}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-400">{item.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Right Main Panel */}
        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === 'preview' ? (
            <div className="mx-auto max-w-4xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-white">Full Merged Score Preview</h2>
                  <p className="text-xs text-slate-400">
                    Live rendering of all auto-merged edits + your current conflict selections
                    (unresolved conflicts temporarily show Ours).
                  </p>
                </div>
              </div>
              <ScoreSvg
                version="merged"
                fullPage
                museScoreAvailable={state.museScoreAvailable}
                refreshKey={JSON.stringify(state.resolutions)}
              />
            </div>
          ) : selectedConflict ? (
            <div className="mx-auto max-w-5xl space-y-5">
              {/* Conflict Header & Controls */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    {selectedConflict.kind === 'measure'
                      ? `${selectedConflict.staffName} — Measure ${selectedConflict.measureNumber}`
                      : `Score Metadata — ${selectedConflict.metaKey}`}
                  </h2>
                  <p className="text-xs text-slate-400">{selectedConflict.description}</p>
                </div>

                <div className="flex items-center gap-2">
                  {selectedConflict.kind === 'measure' && (
                    <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
                      <button
                        onClick={() => setContextBars(0)}
                        className={`rounded px-2.5 py-1 ${
                          contextBars === 0 ? 'bg-slate-700 text-white' : 'text-slate-400'
                        }`}
                      >
                        Measure only
                      </button>
                      <button
                        onClick={() => setContextBars(1)}
                        className={`rounded px-2.5 py-1 ${
                          contextBars === 1 ? 'bg-slate-700 text-white' : 'text-slate-400'
                        }`}
                      >
                        ±1 bar context
                      </button>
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
                    {showXml ? 'Hide XML' : 'Inspect XML'}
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

              {/* Side-by-Side Ours vs Theirs Cards */}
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
                        Ours (Current)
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
                      {currentChoice === 'ours' ? 'Selected Ours' : 'Keep Ours'}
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
                        Theirs (Incoming)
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
                      {currentChoice === 'theirs' ? 'Selected Theirs' : 'Keep Theirs'}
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

              {/* Common Ancestor (Base) */}
              <div
                className={`rounded-xl border p-4 transition ${
                  currentChoice === 'base'
                    ? 'border-slate-400 bg-slate-800/40 ring-2 ring-slate-500/30'
                    : 'border-slate-800/80 bg-slate-900/40'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Common Ancestor (Base)
                    </span>
                    <div className="text-xs text-slate-400">
                      Original version before both branches diverged
                    </div>
                  </div>
                  <button
                    onClick={() => choose(selectedConflict.id, 'base')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      currentChoice === 'base'
                        ? 'bg-slate-200 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {currentChoice === 'base' ? 'Reverted to Base' : 'Revert to Base'}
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
          ) : (
            <div className="flex h-full items-center justify-center text-slate-400">
              No conflicts remaining! Click "Finalize & Export .mscz" above.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
