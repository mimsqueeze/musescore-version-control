import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileMusic,
  FileText,
  GalleryHorizontalEnd,
  GitMerge,
  Moon,
  RotateCcw,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ARCHIVAL_PAPER,
  InteractiveScoreCanvas,
  MAX_SCORE_ZOOM,
  MIN_SCORE_ZOOM,
} from './components/InteractiveScoreCanvas.tsx';
import { MeasureCropSvg } from './components/MeasureCropSvg.tsx';
import { canStitchContinuousExactly } from './utils/stitching.ts';
import type {
  ConflictChoice,
  LayoutsBundle,
  MergeConflict,
  MergeSessionState,
  RenderedScoreLayout,
} from './types.ts';

type LayoutMode = 'continuous' | 'page';

const ZOOM_STEP = 0.1;

export default function App() {
  const [state, setState] = useState<MergeSessionState | null>(null);
  const [bundles, setBundles] = useState<Partial<Record<LayoutMode, LayoutsBundle>>>({});
  const [bundleErrors, setBundleErrors] = useState<Partial<Record<LayoutMode, string>>>({});
  const [exactLayouts, setExactLayouts] = useState<Record<string, RenderedScoreLayout>>({});
  const [polishing, setPolishing] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('continuous');
  const [zoom, setZoom] = useState<number>(0.85);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDark = theme === 'dark';

  const fetchBundleForMode = useCallback((mode: LayoutMode) => {
    fetch(`/api/layouts-bundle?mode=${mode}`)
      .then(async (r) => {
        if (!r.ok) {
          const b = await r.json().catch(() => ({}));
          throw new Error(b.error ?? `Bundle load failed (${r.status})`);
        }
        return (await r.json()) as LayoutsBundle;
      })
      .then((b) => {
        setBundles((prev) => ({ ...prev, [mode]: b }));
      })
      .catch((e) => {
        setBundleErrors((prev) => ({
          ...prev,
          [mode]: e instanceof Error ? e.message : 'Failed to load layouts',
        }));
      });
  }, []);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = (await res.json()) as MergeSessionState;
      setState(data);
      setSelectedId((prev) => prev ?? data.conflicts[0]?.id ?? null);

      if (data.museScoreAvailable) {
        fetchBundleForMode('continuous');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to merge server');
    }
  }, [fetchBundleForMode]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  useEffect(() => {
    if (!state?.museScoreAvailable) return;
    if (!bundles[layoutMode] && !bundleErrors[layoutMode]) {
      fetchBundleForMode(layoutMode);
    }
  }, [layoutMode, state?.museScoreAvailable, bundles, bundleErrors, fetchBundleForMode]);

  const activeBundle = bundles[layoutMode] ?? null;
  const activeBundleError = bundleErrors[layoutMode] ?? null;
  const inspectorBundle = bundles.page ?? bundles.continuous ?? null;

  // Compute canonical key of non-base resolutions so we can seamlessly polish with true MuseScore engraving
  const nonBaseResolutions = useMemo(() => {
    const out: Record<string, ConflictChoice> = {};
    if (!state) return out;
    for (const [k, v] of Object.entries(state.resolutions).sort(([a], [b]) => a.localeCompare(b))) {
      if (v === 'ours' || v === 'theirs') out[k] = v;
    }
    return out;
  }, [state]);

  const hasNonBaseResolutions = Object.keys(nonBaseResolutions).length > 0;
  const exactCacheKey = `${layoutMode}:${JSON.stringify(nonBaseResolutions)}`;

  // In Horizontal (continuous) mode, vertical-column SVG stitching composes exact native
  // MuseScore measure strips directly in the browser in 0ms — no server re-engrave needed!
  const isStitchedContinuous = useMemo(
    () =>
      layoutMode === 'continuous' &&
      canStitchContinuousExactly(activeBundle, state?.conflicts ?? [], nonBaseResolutions),
    [layoutMode, activeBundle, state?.conflicts, nonBaseResolutions]
  );

  const activeExactLayout = isStitchedContinuous
    ? null
    : hasNonBaseResolutions
      ? exactLayouts[exactCacheKey] ?? null
      : activeBundle?.base ?? null;

  // Fetch exact natively re-engraved layout for Page mode (or fallback if continuous isn't fully stitched).
  useEffect(() => {
    if (
      isStitchedContinuous ||
      !state?.museScoreAvailable ||
      !activeBundle ||
      !hasNonBaseResolutions
    ) {
      setPolishing(false);
      return;
    }
    if (exactLayouts[exactCacheKey]) {
      setPolishing(false);
      return;
    }

    const controller = new AbortController();
    let spinnerTimer: number | null = null;

    const timer = window.setTimeout(() => {
      // Only show the subtle "Aligning..." toast if rendering actually takes >220ms (cold miss)
      spinnerTimer = window.setTimeout(() => {
        if (!controller.signal.aborted) setPolishing(true);
      }, 220);

      const params = new URLSearchParams({
        version: 'merged',
        mode: layoutMode,
        res: JSON.stringify(nonBaseResolutions),
      });
      fetch(`/api/layout?${params.toString()}`, { signal: controller.signal })
        .then(async (r) => {
          if (!r.ok) throw new Error(`Layout polish failed (${r.status})`);
          return (await r.json()) as RenderedScoreLayout;
        })
        .then((layout) => {
          if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
          setExactLayouts((prev) => ({ ...prev, [exactCacheKey]: layout }));
          setPolishing(false);
        })
        .catch(() => {
          if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
          if (!controller.signal.aborted) setPolishing(false);
        });
    }, 60);

    return () => {
      window.clearTimeout(timer);
      if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
      controller.abort();
      setPolishing(false);
    };
  }, [
    isStitchedContinuous,
    state?.museScoreAvailable,
    activeBundle,
    hasNonBaseResolutions,
    exactCacheKey,
    exactLayouts,
    layoutMode,
    nonBaseResolutions,
  ]);

  const selectedConflict: MergeConflict | undefined = useMemo(
    () => state?.conflicts.find((c) => c.id === selectedId),
    [state, selectedId]
  );

  const currentIndex = useMemo(() => {
    if (!state || !selectedConflict) return -1;
    return state.conflicts.findIndex((c) => c.id === selectedConflict.id);
  }, [state, selectedConflict]);

  const prevConflict =
    state && currentIndex > 0 ? state.conflicts[currentIndex - 1] : null;
  const nextConflict =
    state && currentIndex >= 0 && currentIndex < state.conflicts.length - 1
      ? state.conflicts[currentIndex + 1]
      : null;

  // Speculatively pre-render candidate exact engravings for the active conflict
  // (plus the next conflict once the active one is resolved) in one batched MuseScore run
  // while the user reads the cards, so clicking an option snaps to exact alignment in ~15ms!
  const selectedIsResolved = Boolean(selectedConflict && state?.resolutions[selectedConflict.id]);
  useEffect(() => {
    if (
      isStitchedContinuous ||
      !state?.museScoreAvailable ||
      !activeBundle ||
      !selectedConflict
    ) {
      return;
    }

    const targetIds: string[] = [selectedConflict.id];
    if (selectedIsResolved && nextConflict) {
      targetIds.push(nextConflict.id);
    }

    const timer = window.setTimeout(() => {
      fetch('/api/prefetch-layouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: layoutMode,
          resolutions: nonBaseResolutions,
          conflictIds: targetIds,
        }),
      }).catch(() => {});
    }, 120);

    return () => window.clearTimeout(timer);
  }, [
    isStitchedContinuous,
    state?.museScoreAvailable,
    activeBundle,
    selectedConflict,
    selectedIsResolved,
    nextConflict,
    layoutMode,
    nonBaseResolutions,
  ]);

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
  }

  function getAvailableOptions(c: MergeConflict): ConflictChoice[] {
    if (c.changeType === 'ours-only') return ['ours', 'base'];
    if (c.changeType === 'theirs-only') return ['theirs', 'base'];
    if (c.changeType === 'both-identical') return ['ours', 'base'];
    return ['ours', 'theirs', 'base'];
  }

  function adjustZoom(delta: number) {
    setZoom((z) => {
      const next = Math.round((z + delta) * 100) / 100;
      return Math.min(MAX_SCORE_ZOOM, Math.max(MIN_SCORE_ZOOM, next));
    });
  }

  const choose = useCallback(
    async (conflictId: string, choice: ConflictChoice) => {
      if (!state) return;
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
    },
    [state]
  );

  // Keyboard shortcuts: Left/Right arrows step Prev/Next; 1/2/3 pick an option card
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft' && prevConflict) {
        e.preventDefault();
        setSelectedId(prevConflict.id);
      } else if (e.key === 'ArrowRight' && nextConflict) {
        e.preventDefault();
        setSelectedId(nextConflict.id);
      } else if (selectedConflict && (e.key === '1' || e.key === '2' || e.key === '3')) {
        const opts = getAvailableOptions(selectedConflict);
        const picked = opts[Number(e.key) - 1];
        if (picked) {
          e.preventDefault();
          void choose(selectedConflict.id, picked);
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [prevConflict, nextConflict, selectedConflict, choose]);

  async function resetSession() {
    if (!state) return;
    setResetting(true);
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
        Loading score...
      </div>
    );
  }

  const currentChoice = selectedConflict ? state.resolutions[selectedConflict.id] : undefined;

  function formatConflictLabel(c: MergeConflict): string {
    if (c.kind === 'measure') {
      const start = c.measureNumber ?? 1;
      const end = c.endMeasureNumber ?? start;
      return end > start
        ? `${c.staffName} · mm. ${start}–${end}`
        : `${c.staffName} · m.${start}`;
    }
    if (c.kind === 'text') {
      const style = c.textStyle ?? 'text';
      return style.charAt(0).toUpperCase() + style.slice(1);
    }
    return c.metaKey ?? 'Metadata';
  }

  function optionMeta(opt: ConflictChoice, c: MergeConflict) {
    if (opt === 'ours') {
      return {
        label: c.changeType === 'both-identical' ? 'Both Branches' : state!.oursLabel,
        actionLabel: 'Accept',
        selectedLabel: 'Accepted ✓',
        summary: c.oursSummary,
        activeCard: isDark
          ? 'border-indigo-400 bg-indigo-950/35 ring-1 ring-indigo-400/25'
          : 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/20',
        idleCard: isDark
          ? 'border-stone-800 bg-stone-900/70 hover:border-indigo-500/50'
          : 'border-stone-200 bg-white hover:border-indigo-300',
        accentText: isDark ? 'text-indigo-300' : 'text-indigo-700',
        btnActive: 'bg-indigo-600 text-white',
        btnIdle: isDark
          ? 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-600 hover:text-white'
          : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-700 hover:text-white',
      };
    }
    if (opt === 'theirs') {
      return {
        label: state!.theirsLabel,
        actionLabel: 'Accept',
        selectedLabel: 'Accepted ✓',
        summary: c.theirsSummary,
        activeCard: isDark
          ? 'border-teal-400 bg-teal-950/35 ring-1 ring-teal-400/25'
          : 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/20',
        idleCard: isDark
          ? 'border-stone-800 bg-stone-900/70 hover:border-teal-500/50'
          : 'border-stone-200 bg-white hover:border-teal-300',
        accentText: isDark ? 'text-teal-300' : 'text-teal-700',
        btnActive: 'bg-teal-600 text-white',
        btnIdle: isDark
          ? 'bg-teal-500/20 text-teal-200 hover:bg-teal-600 hover:text-white'
          : 'bg-teal-50 text-teal-800 hover:bg-teal-700 hover:text-white',
      };
    }
    return {
      label: 'Base (Original)',
      actionLabel: 'Keep Base',
      selectedLabel: 'Kept Base ✓',
      summary: c.baseSummary,
      activeCard: isDark
        ? 'border-stone-400 bg-stone-800/70 ring-1 ring-stone-400/20'
        : 'border-stone-500 bg-stone-100/90 ring-1 ring-stone-500/20',
      idleCard: isDark
        ? 'border-stone-800 bg-stone-900/60 hover:border-stone-600'
        : 'border-stone-200 bg-white hover:border-stone-300',
      accentText: isDark ? 'text-stone-400' : 'text-stone-500',
      btnActive: isDark ? 'bg-stone-200 text-stone-950' : 'bg-stone-800 text-white',
      btnIdle: isDark
        ? 'bg-stone-800 text-stone-200 hover:bg-stone-700'
        : 'bg-stone-100 text-stone-700 hover:bg-stone-800 hover:text-white',
    };
  }

  function renderOptionCard(
    opt: ConflictChoice,
    conflict: MergeConflict,
    shortcutNumber: number
  ) {
    const meta = optionMeta(opt, conflict);
    const isChosen = currentChoice === opt;
    return (
      <button
        key={opt}
        type="button"
        onClick={() => choose(conflict.id, opt)}
        className={`group flex w-full cursor-pointer flex-col rounded-xl border p-3 text-left transition active:scale-[0.995] ${
          isChosen ? meta.activeCard : meta.idleCard
        }`}
      >
        <div className="mb-2 flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <kbd
              className={`inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 font-mono text-[10px] font-semibold ${
                isChosen
                  ? isDark
                    ? 'border-stone-500 bg-stone-800 text-stone-100'
                    : 'border-stone-400 bg-white text-stone-900'
                  : isDark
                    ? 'border-stone-700 bg-stone-900 text-stone-400'
                    : 'border-stone-300 bg-stone-100 text-stone-500'
              }`}
            >
              {shortcutNumber}
            </kbd>
            <span className={`text-xs font-semibold ${meta.accentText}`}>{meta.label}</span>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
              isChosen
                ? meta.btnActive
                : isDark
                  ? 'bg-stone-800/80 text-stone-400 group-hover:bg-stone-700 group-hover:text-stone-100'
                  : 'bg-stone-100 text-stone-500 group-hover:bg-stone-200 group-hover:text-stone-900'
            }`}
          >
            {isChosen ? (
              <>
                <Check className="h-3 w-3" />
                {opt === 'base' ? 'Kept' : 'Selected'}
              </>
            ) : (
              'Click to choose'
            )}
          </span>
        </div>

        <div className="w-full">
          {conflict.kind === 'measure' ? (
            <MeasureCropSvg
              layout={inspectorBundle ? inspectorBundle[opt] : null}
              staffIndex={staffIndexById.get(conflict.staffId ?? '') ?? 0}
              startMeasureIndex={conflict.measureIndex ?? 0}
              endMeasureIndex={conflict.endMeasureIndex}
              paperColor={ARCHIVAL_PAPER}
            />
          ) : (
            <div
              className="rounded-lg border border-stone-300/70 p-3 font-serif text-base font-semibold text-stone-900"
              style={{ backgroundColor: ARCHIVAL_PAPER }}
            >
              {meta.summary}
            </div>
          )}
        </div>
      </button>
    );
  }

  const isHorizontal = layoutMode === 'continuous';

  return (
    <div
      data-theme={theme}
      className={`flex h-screen flex-col overflow-hidden transition-colors duration-200 ${
        isDark ? 'bg-[#171614] text-stone-100' : 'bg-[#efeae0] text-stone-900'
      }`}
    >
      {/* Minimal Top Bar */}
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
          <div className="flex items-baseline gap-3">
            <h1 className="font-serif text-lg font-semibold tracking-tight">
              {state.scoreName}
            </h1>
            <span className={`text-xs ${isDark ? 'text-stone-400' : 'text-stone-500'}`}>
              <span className={isDark ? 'text-indigo-300' : 'text-indigo-700'}>
                {state.oursLabel}
              </span>
              {' + '}
              <span className={isDark ? 'text-teal-300' : 'text-teal-700'}>
                {state.theirsLabel}
              </span>
              {' → Base'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Horizontal vs Page Format Toggle */}
          <div
            className={`flex rounded-lg border p-0.5 text-xs ${
              isDark
                ? 'border-stone-800 bg-stone-900'
                : 'border-stone-200 bg-stone-100/80'
            }`}
          >
            <button
              onClick={() => setLayoutMode('continuous')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                isHorizontal
                  ? isDark
                    ? 'bg-stone-700 text-white'
                    : 'bg-white text-stone-900 shadow-2xs'
                  : isDark
                    ? 'text-stone-400 hover:text-stone-200'
                    : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <GalleryHorizontalEnd className="h-3.5 w-3.5" />
              Horizontal
            </button>
            <button
              onClick={() => setLayoutMode('page')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                !isHorizontal
                  ? isDark
                    ? 'bg-stone-700 text-white'
                    : 'bg-white text-stone-900 shadow-2xs'
                  : isDark
                    ? 'text-stone-400 hover:text-stone-200'
                    : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Page
            </button>
          </div>

          <button
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
              isDark
                ? 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 hover:text-white'
                : 'border-stone-300 bg-white text-stone-600 hover:bg-stone-50 hover:text-stone-950'
            }`}
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            disabled={resetting}
            onClick={resetSession}
            title="Reset all review choices back to Base"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
              isDark
                ? 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 hover:text-white'
                : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50 hover:text-stone-950'
            }`}
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            Reset
          </button>

          {!selectedConflict && state.conflicts.length > 0 && (
            <button
              onClick={() => selectConflict(state.conflicts[0].id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isDark
                  ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500'
                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              Review ({resolvedCount}/{state.conflicts.length})
            </button>
          )}

          <button
            disabled={!allResolved || saving}
            onClick={finalizeMerge}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              allResolved
                ? isDark
                  ? 'bg-emerald-500 text-stone-950 hover:bg-emerald-400'
                  : 'bg-stone-900 text-[#fcfbf7] hover:bg-stone-800'
                : isDark
                  ? 'cursor-not-allowed bg-stone-800 text-stone-500'
                  : 'cursor-not-allowed border border-stone-200 bg-stone-100 text-stone-400'
            }`}
          >
            <FileMusic className="h-3.5 w-3.5" />
            {saving
              ? 'Exporting...'
              : allResolved
                ? 'Export .mscz'
                : `Export (${resolvedCount}/${state.conflicts.length})`}
          </button>
        </div>
      </header>

      {state.savedOutputPath && (
        <div
          className={`flex shrink-0 items-center gap-2 border-b px-6 py-2 text-xs ${
            isDark
              ? 'border-emerald-800/60 bg-emerald-950/60 text-emerald-200'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          <span>
            Exported to{' '}
            <code className="rounded px-1.5 py-0.5 font-mono opacity-90">
              {state.savedOutputPath}
            </code>
          </span>
        </div>
      )}

      {error && (
        <div className="shrink-0 border-b border-rose-300 bg-rose-50 px-6 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Main Workspace:
          - Horizontal mode: full-width score on top + conflict dock along bottom
          - Page mode: conflict menu on the LEFT + centered pages on the right */}
      <div
        className={`flex min-h-0 flex-1 overflow-hidden ${
          isHorizontal ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Page Mode: Conflict Resolution Menu on the LEFT */}
        {!isHorizontal && selectedConflict && (
          <aside
            className={`flex w-[400px] shrink-0 flex-col border-r ${
              isDark
                ? 'border-stone-800 bg-[#1e1d1a]'
                : 'border-stone-300/75 bg-[#fcfbf7]'
            }`}
          >
            <div
              className={`flex items-start justify-between border-b p-4 ${
                isDark ? 'border-stone-800' : 'border-stone-200/90'
              }`}
            >
              <div>
                <h3 className="font-serif text-base font-semibold">
                  {formatConflictLabel(selectedConflict)}
                </h3>
                <p
                  className={`mt-0.5 text-[11px] ${
                    isDark ? 'text-stone-400' : 'text-stone-500'
                  }`}
                >
                  {selectedConflict.description}
                </p>
              </div>
              <button
                onClick={() => selectConflict(null)}
                className={`rounded-md p-1 transition ${
                  isDark
                    ? 'text-stone-400 hover:bg-stone-800 hover:text-white'
                    : 'text-stone-400 hover:bg-stone-100 hover:text-stone-800'
                }`}
                title="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
              {selectedConflict.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-400/50 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>{selectedConflict.warnings.join(' ')}</div>
                </div>
              )}

              {getAvailableOptions(selectedConflict).map((opt, idx) =>
                renderOptionCard(opt, selectedConflict, idx + 1)
              )}
            </div>

            {/* Bounded Previous / Next Footer + Keyboard Hint */}
            <div
              className={`shrink-0 space-y-2 border-t px-4 py-2.5 ${
                isDark
                  ? 'border-stone-800 bg-[#1a1916]'
                  : 'border-stone-200/90 bg-[#f6f3eb]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!prevConflict}
                  onClick={() => prevConflict && selectConflict(prevConflict.id)}
                  title={
                    prevConflict
                      ? `Previous: ${formatConflictLabel(prevConflict)} (←)`
                      : 'First change'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    isDark
                      ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500 hover:text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:text-stone-950'
                  }`}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>

                <span
                  className={`font-mono text-[11px] ${
                    isDark ? 'text-stone-400' : 'text-stone-500'
                  }`}
                >
                  {currentIndex + 1} / {state.conflicts.length}
                </span>

                <button
                  type="button"
                  disabled={!nextConflict}
                  onClick={() => nextConflict && selectConflict(nextConflict.id)}
                  title={
                    nextConflict
                      ? `Next: ${formatConflictLabel(nextConflict)} (→)`
                      : 'Last change'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    isDark
                      ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500 hover:text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:text-stone-950'
                  }`}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div
                className={`flex items-center justify-center gap-3 text-[10px] ${
                  isDark ? 'text-stone-500' : 'text-stone-500'
                }`}
              >
                <span>
                  <kbd className="rounded border border-current/25 px-1 font-mono">1</kbd>–
                  <kbd className="rounded border border-current/25 px-1 font-mono">3</kbd> choose
                </span>
                <span>
                  <kbd className="rounded border border-current/25 px-1 font-mono">←</kbd>{' '}
                  <kbd className="rounded border border-current/25 px-1 font-mono">→</kbd> navigate
                </span>
              </div>
            </div>
          </aside>
        )}

        {/* Score Viewport */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Compact Legend + Zoom Controls */}
            <div
              className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-6 py-2 ${
                isDark
                  ? 'border-stone-800/80 bg-[#1a1916]'
                  : 'border-stone-300/60 bg-[#f4f0e7]'
              }`}
            >
              <div
                className={`flex items-center gap-4 text-xs ${
                  isDark ? 'text-stone-400' : 'text-stone-600'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-600" />
                  3-Way
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" />
                  {state.oursLabel}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
                  {state.theirsLabel}
                </span>
              </div>

              {/* Score Zoom Control (Ctrl+Scroll / Pinch inside score box also zooms canvas only) */}
              <div
                className={`flex items-center gap-1 rounded-lg border p-0.5 text-xs ${
                  isDark
                    ? 'border-stone-800 bg-stone-900 text-stone-300'
                    : 'border-stone-300/80 bg-[#fcfbf7] text-stone-700'
                }`}
              >
                <button
                  onClick={() => adjustZoom(-ZOOM_STEP)}
                  disabled={zoom <= MIN_SCORE_ZOOM}
                  title="Zoom out score (or Ctrl + Scroll / Pinch in score)"
                  className={`rounded p-1 transition disabled:opacity-35 ${
                    isDark ? 'hover:bg-stone-800' : 'hover:bg-stone-200/70'
                  }`}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setZoom(isHorizontal ? 0.85 : 1)}
                  title="Reset zoom (Ctrl+0 in score)"
                  className={`min-w-[46px] rounded px-1.5 py-0.5 text-center font-mono text-[11px] font-medium transition ${
                    isDark ? 'hover:bg-stone-800' : 'hover:bg-stone-200/70'
                  }`}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  onClick={() => adjustZoom(ZOOM_STEP)}
                  disabled={zoom >= MAX_SCORE_ZOOM}
                  title="Zoom in score (or Ctrl + Scroll / Pinch in score)"
                  className={`rounded p-1 transition disabled:opacity-35 ${
                    isDark ? 'hover:bg-stone-800' : 'hover:bg-stone-200/70'
                  }`}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <InteractiveScoreCanvas
              bundle={activeBundle}
              exactLayout={activeExactLayout}
              polishing={polishing}
              bundleError={activeBundleError}
              layoutMode={layoutMode}
              zoom={zoom}
              onZoomChange={setZoom}
              staves={state.staves}
              conflicts={state.conflicts}
              resolutions={state.resolutions}
              selectedConflictId={selectedConflict?.id ?? null}
              oursLabel={state.oursLabel}
              theirsLabel={state.theirsLabel}
              isDark={isDark}
              museScoreAvailable={state.museScoreAvailable}
              onSelectConflict={(id) => selectConflict(id)}
            />
          </div>

          {/* Horizontal Mode: Conflict Resolution Dock at the BOTTOM */}
          {isHorizontal && selectedConflict && (
            <section
              className={`flex max-h-[45vh] shrink-0 flex-col border-t ${
                isDark
                  ? 'border-stone-800 bg-[#1e1d1a]'
                  : 'border-stone-300/80 bg-[#fcfbf7]'
              }`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-2.5 ${
                  isDark ? 'border-stone-800' : 'border-stone-200/90'
                }`}
              >
                <div className="flex items-baseline gap-3">
                  <h3 className="font-serif text-base font-semibold">
                    {formatConflictLabel(selectedConflict)}
                  </h3>
                  <span
                    className={`text-xs ${
                      isDark ? 'text-stone-400' : 'text-stone-500'
                    }`}
                  >
                    {selectedConflict.description}
                  </span>
                </div>

                <button
                  onClick={() => selectConflict(null)}
                  className={`rounded-md p-1 transition ${
                    isDark
                      ? 'text-stone-400 hover:bg-stone-800 hover:text-white'
                      : 'text-stone-400 hover:bg-stone-100 hover:text-stone-800'
                  }`}
                  title="Close panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
                {selectedConflict.warnings.length > 0 && (
                  <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-400/50 bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>{selectedConflict.warnings.join(' ')}</div>
                  </div>
                )}

                <div
                  className={`grid grid-cols-1 gap-3.5 ${
                    getAvailableOptions(selectedConflict).length === 3
                      ? 'md:grid-cols-3'
                      : 'md:grid-cols-2'
                  }`}
                >
                  {getAvailableOptions(selectedConflict).map((opt, idx) =>
                    renderOptionCard(opt, selectedConflict, idx + 1)
                  )}
                </div>
              </div>

              {/* Bounded Previous / Next Navigation Bar + Keyboard Shortcut Instructions */}
              <div
                className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-2 ${
                  isDark
                    ? 'border-stone-800 bg-[#1a1916]'
                    : 'border-stone-200/90 bg-[#f6f3eb]'
                }`}
              >
                <button
                  type="button"
                  disabled={!prevConflict}
                  onClick={() => prevConflict && selectConflict(prevConflict.id)}
                  title={
                    prevConflict
                      ? `Previous: ${formatConflictLabel(prevConflict)} (←)`
                      : 'First change'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    isDark
                      ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500 hover:text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:text-stone-950'
                  }`}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>
                    {prevConflict ? formatConflictLabel(prevConflict) : 'Previous'}
                  </span>
                </button>

                <div
                  className={`flex flex-wrap items-center gap-4 text-[11px] ${
                    isDark ? 'text-stone-400' : 'text-stone-500'
                  }`}
                >
                  <span className="font-mono font-medium">
                    Change {currentIndex + 1} of {state.conflicts.length}
                  </span>
                  <span className="hidden items-center gap-2.5 sm:inline-flex">
                    <span className="opacity-35">·</span>
                    <span>
                      Press{' '}
                      <kbd className="rounded border border-current/25 px-1 font-mono text-[10px]">
                        1
                      </kbd>
                      –
                      <kbd className="rounded border border-current/25 px-1 font-mono text-[10px]">
                        3
                      </kbd>{' '}
                      to choose
                    </span>
                    <span className="opacity-35">·</span>
                    <span>
                      <kbd className="rounded border border-current/25 px-1 font-mono text-[10px]">
                        ←
                      </kbd>{' '}
                      <kbd className="rounded border border-current/25 px-1 font-mono text-[10px]">
                        →
                      </kbd>{' '}
                      to switch change
                    </span>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!nextConflict}
                  onClick={() => nextConflict && selectConflict(nextConflict.id)}
                  title={
                    nextConflict
                      ? `Next: ${formatConflictLabel(nextConflict)} (→)`
                      : 'Last change'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    isDark
                      ? 'border-stone-700 bg-stone-900 text-stone-200 hover:border-stone-500 hover:text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:text-stone-950'
                  }`}
                >
                  <span>
                    {nextConflict ? formatConflictLabel(nextConflict) : 'Next'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          )}
      </div>
    </div>
  );
}
