import type {
  ConflictChoice,
  LayoutsBundle,
  MeasureBox,
  MergeConflict,
  RenderedScoreLayout,
} from '../types.ts';

export interface ColumnSourceMatch {
  /** `'base'`, a branch id, or `'extra'` */
  source: string;
  extraKey?: string;
}

export function normalizeChoice(
  conflict: Pick<MergeConflict, 'options'>,
  choice: ConflictChoice | undefined
): string {
  if (!choice || choice === 'base') return 'base';
  const opt = conflict.options.find((o) => o.id === choice || o.proposedBy.includes(choice));
  return opt ? opt.id : 'base';
}

export function contentChoiceForSource(
  conflict: Pick<MergeConflict, 'options'>,
  source: string
): string {
  if (source === 'base') return 'base';
  const opt = conflict.options.find((o) => o.proposedBy.includes(source));
  return opt ? opt.id : 'base';
}

export function getColumnConflicts(
  conflicts: MergeConflict[],
  measureIndex: number
): MergeConflict[] {
  return conflicts
    .filter(
      (c) =>
        c.kind === 'measure' &&
        c.measureIndex !== undefined &&
        measureIndex >= c.measureIndex &&
        measureIndex <= (c.endMeasureIndex ?? c.measureIndex)
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function resolveColumnSource(
  columnConflicts: MergeConflict[],
  resolutions: Record<string, ConflictChoice>,
  sourceIds: string[]
): ColumnSourceMatch {
  if (columnConflicts.length === 0) return { source: 'base' };

  const normalized = columnConflicts.map((c) => ({
    conflict: c,
    eff: normalizeChoice(c, resolutions[c.id]),
  }));

  if (normalized.every((item) => item.eff === 'base')) return { source: 'base' };
  for (const s of sourceIds) {
    if (normalized.every((item) => item.eff === contentChoiceForSource(item.conflict, s))) {
      return { source: s };
    }
  }

  const extraResolutions: Record<string, ConflictChoice> = {};
  for (const item of normalized) {
    if (item.eff !== 'base') {
      extraResolutions[item.conflict.id] = item.eff;
    }
  }
  return {
    source: 'extra',
    extraKey: JSON.stringify(extraResolutions),
  };
}

export function getLayoutForSource(
  bundle: LayoutsBundle,
  sourceId: string
): RenderedScoreLayout | null {
  if (sourceId === 'base') return bundle.base;
  return bundle.branches[sourceId] ?? null;
}

export function getLayoutForColumnMatch(
  bundle: LayoutsBundle,
  match: ColumnSourceMatch
): { key: string; layout: RenderedScoreLayout } | null {
  if (match.source === 'base') return { key: 'base', layout: bundle.base };
  if (match.source !== 'extra') {
    const layout = bundle.branches[match.source];
    return layout ? { key: match.source, layout } : null;
  }
  if (match.extraKey && bundle.extras?.[match.extraKey]) {
    return { key: `extra:${match.extraKey}`, layout: bundle.extras[match.extraKey] };
  }
  return null;
}

export interface StitchedRun {
  key: string;
  sourceKey: string;
  layout: RenderedScoreLayout;
  startMeasure: number;
  endMeasure: number;
  srcX: number;
  dstX: number;
  yOffset: number;
  width: number;
}

export interface StitchedContinuousScore {
  totalWidth: number;
  totalHeight: number;
  runs: StitchedRun[];
  measures: MeasureBox[];
  firstStripSourceKey: string;
}

/**
 * Checks whether every measure column in continuous mode has a pre-rendered exact MuseScore
 * layout in `bundle` (`base` + 1..N `branches` + cross-staff `extras`), enabling 0ms stitching.
 */
export function canStitchContinuousExactly(
  bundle: LayoutsBundle | null,
  conflicts: MergeConflict[],
  resolutions: Record<string, ConflictChoice>,
  sourceIds: string[]
): boolean {
  if (!bundle || bundle.base.pages.length !== 1 || bundle.base.measures.length === 0) {
    return false;
  }
  const measureCount = bundle.base.measures.length;
  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    const match = resolveColumnSource(col, resolutions, sourceIds);
    if (!getLayoutForColumnMatch(bundle, match)) return false;
  }
  return true;
}

/**
 * Builds contiguous full-height vertical column runs across all staves at their native
 * MuseScore widths for 1..N branches.
 */
export function buildStitchedContinuousScore(
  bundle: LayoutsBundle,
  conflicts: MergeConflict[],
  resolutions: Record<string, ConflictChoice>,
  sourceIds: string[]
): StitchedContinuousScore | null {
  const basePage = bundle.base.pages[0];
  if (!basePage || bundle.base.measures.length === 0) return null;

  const measureCount = bundle.base.measures.length;
  const totalHeight = basePage.viewBox.height;
  const baseStaff0Top = bundle.base.measures[0]?.staffBands[0]?.top ?? 0;

  const rawRuns: Array<{
    sourceKey: string;
    layout: RenderedScoreLayout;
    startMeasure: number;
    endMeasure: number;
  }> = [];

  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    const match = resolveColumnSource(col, resolutions, sourceIds);
    const resolved = getLayoutForColumnMatch(bundle, match);
    if (!resolved) return null;

    const prev = rawRuns[rawRuns.length - 1];
    if (prev && prev.sourceKey === resolved.key) {
      prev.endMeasure = m;
    } else {
      rawRuns.push({
        sourceKey: resolved.key,
        layout: resolved.layout,
        startMeasure: m,
        endMeasure: m,
      });
    }
  }

  const runs: StitchedRun[] = [];
  const stitchedMeasures: MeasureBox[] = [];
  let cursorX = 0;

  for (let rIdx = 0; rIdx < rawRuns.length; rIdx++) {
    const r = rawRuns[rIdx];
    const srcPage = r.layout.pages[0];
    const srcMeasureMap = new Map(r.layout.measures.map((mb) => [mb.measureIndex, mb]));
    const firstM = srcMeasureMap.get(r.startMeasure);
    const lastM = srcMeasureMap.get(r.endMeasure);
    if (!srcPage || !firstM || !lastM) return null;

    const srcX = r.startMeasure === 0 ? srcPage.viewBox.x : firstM.x;
    const srcRight =
      r.endMeasure === measureCount - 1
        ? srcPage.viewBox.x + srcPage.viewBox.width
        : lastM.x + lastM.width;
    const width = Math.max(1, srcRight - srcX);

    const srcStaff0Top = firstM.staffBands[0]?.top ?? baseStaff0Top;
    const yOffset = Math.abs(baseStaff0Top - srcStaff0Top) > 0.5 ? baseStaff0Top - srcStaff0Top : 0;

    const dstX = cursorX;
    const dx = dstX - srcX;

    runs.push({
      key: `${rIdx}-${r.sourceKey}-${r.startMeasure}-${r.endMeasure}`,
      sourceKey: r.sourceKey,
      layout: r.layout,
      startMeasure: r.startMeasure,
      endMeasure: r.endMeasure,
      srcX,
      dstX,
      yOffset,
      width,
    });

    for (let m = r.startMeasure; m <= r.endMeasure; m++) {
      const mb = srcMeasureMap.get(m);
      if (!mb) continue;
      stitchedMeasures.push({
        ...mb,
        page: 0,
        x: mb.x + dx,
        y: mb.y + yOffset,
        staffBands:
          yOffset === 0
            ? mb.staffBands
            : mb.staffBands.map((b) => ({ top: b.top + yOffset, bottom: b.bottom + yOffset })),
      });
    }

    cursorX += width;
  }

  // Balanced editorial breathing room (~1250 SVG units) below the bottom-most staff
  let maxStaffBottom = 0;
  for (const mb of stitchedMeasures) {
    const lastBand = mb.staffBands[mb.staffBands.length - 1];
    if (lastBand && lastBand.bottom > maxStaffBottom) {
      maxStaffBottom = lastBand.bottom;
    }
  }
  const trimmedHeight =
    maxStaffBottom > 0 ? Math.min(totalHeight, Math.ceil(maxStaffBottom + 1250)) : totalHeight;

  return {
    totalWidth: cursorX,
    totalHeight: trimmedHeight,
    runs,
    measures: stitchedMeasures,
    firstStripSourceKey: runs[0]?.sourceKey ?? 'base',
  };
}
