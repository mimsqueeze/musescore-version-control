import type {
  ConflictChoice,
  LayoutsBundle,
  MeasureBox,
  MergeConflict,
  RenderedScoreLayout,
} from '../types.ts';

export interface ColumnSourceMatch {
  source: 'base' | 'ours' | 'theirs' | 'extra';
  extraKey?: string;
}

export function effectiveBranchChoice(
  conflict: Pick<MergeConflict, 'changeType'>,
  choice: ConflictChoice | undefined
): ConflictChoice {
  const c = choice ?? 'base';
  if (conflict.changeType === 'ours-only' && c === 'theirs') return 'base';
  if (conflict.changeType === 'theirs-only' && c === 'ours') return 'base';
  if (conflict.changeType === 'both-identical' && c === 'theirs') return 'ours';
  return c;
}

function oursContentChoice(conflict: Pick<MergeConflict, 'changeType'>): ConflictChoice {
  return conflict.changeType === 'theirs-only' ? 'base' : 'ours';
}

function theirsContentChoice(conflict: Pick<MergeConflict, 'changeType'>): ConflictChoice {
  if (conflict.changeType === 'ours-only') return 'base';
  if (conflict.changeType === 'both-identical') return 'ours';
  return 'theirs';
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
  resolutions: Record<string, ConflictChoice>
): ColumnSourceMatch {
  if (columnConflicts.length === 0) return { source: 'base' };

  const normalized = columnConflicts.map((c) => ({
    conflict: c,
    eff: effectiveBranchChoice(c, resolutions[c.id]),
  }));

  if (normalized.every((item) => item.eff === 'base')) return { source: 'base' };
  if (normalized.every((item) => item.eff === oursContentChoice(item.conflict))) {
    return { source: 'ours' };
  }
  if (normalized.every((item) => item.eff === theirsContentChoice(item.conflict))) {
    return { source: 'theirs' };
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

export function getLayoutForColumnMatch(
  bundle: LayoutsBundle,
  match: ColumnSourceMatch
): { key: string; layout: RenderedScoreLayout } | null {
  if (match.source === 'base') return { key: 'base', layout: bundle.base };
  if (match.source === 'ours') return { key: 'ours', layout: bundle.ours };
  if (match.source === 'theirs') return { key: 'theirs', layout: bundle.theirs };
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
 * layout in `bundle` (Base / Ours / Theirs / cross-staff extras), enabling 0ms exact stitching.
 */
export function canStitchContinuousExactly(
  bundle: LayoutsBundle | null,
  conflicts: MergeConflict[],
  resolutions: Record<string, ConflictChoice>
): boolean {
  if (!bundle || bundle.base.pages.length !== 1 || bundle.base.measures.length === 0) {
    return false;
  }
  const measureCount = bundle.base.measures.length;
  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    const match = resolveColumnSource(col, resolutions);
    if (!getLayoutForColumnMatch(bundle, match)) return false;
  }
  return true;
}

/**
 * Builds contiguous full-height vertical column runs across all staves at their native
 * MuseScore widths. Because MuseScore places every barline strictly inside its own measure
 * (`m.x + m.width - 7.5`) and centers RehearsalMarks at `m.x ± 0.1`, placing runs edge-to-edge
 * yields 0ms exact engraving with zero doubled barlines or broken hairpins.
 */
export function buildStitchedContinuousScore(
  bundle: LayoutsBundle,
  conflicts: MergeConflict[],
  resolutions: Record<string, ConflictChoice>
): StitchedContinuousScore | null {
  const basePage = bundle.base.pages[0];
  if (!basePage || bundle.base.measures.length === 0) return null;

  const measureCount = bundle.base.measures.length;
  const totalHeight = basePage.viewBox.height;
  const baseStaff0Top = bundle.base.measures[0]?.staffBands[0]?.top ?? 0;

  // 1. Resolve source layout for each measure column and merge contiguous runs from the same source
  const rawRuns: Array<{
    sourceKey: string;
    layout: RenderedScoreLayout;
    startMeasure: number;
    endMeasure: number;
  }> = [];

  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    const match = resolveColumnSource(col, resolutions);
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

  // 2. Compute exact native horizontal spans & stitched MeasureBoxes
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

    // First strip includes left margin, instrument labels & opening system bracket/clefs;
    // Last strip includes final double barline & right page margin.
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

  // Trim excess dead paper below the bottom-most staff while keeping balanced editorial
  // breathing room (~1250 SVG units) to mirror the top title/header space and frame dynamics/boxes.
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
