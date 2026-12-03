import type { ConflictResolutionMap, MergeConflict } from './types.js';

export interface ColumnSourceMatch {
  /** `'base'`, a branch id, or `'extra'` for a pre-rendered cross-staff combination */
  source: string;
  extraKey?: string;
  extraResolutions?: ConflictResolutionMap;
}

export interface CrossStaffExtraCombo {
  key: string;
  resolutions: ConflictResolutionMap;
}

type StitchConflict = Pick<
  MergeConflict,
  'id' | 'kind' | 'measureIndex' | 'endMeasureIndex'
> & { options: Array<{ id: string; proposedBy: string[] }> };

/**
 * Normalizes a selected choice to the id of the option whose content it represents
 * (`'base'` for unknown / non-proposing branches whose content equals base).
 */
export function normalizeChoice(
  conflict: Pick<StitchConflict, 'options'>,
  choice: string | undefined
): string {
  if (!choice || choice === 'base') return 'base';
  const opt = conflict.options.find((o) => o.id === choice || o.proposedBy.includes(choice));
  return opt ? opt.id : 'base';
}

/** Option id whose content is what `source` (a whole-score render) shows at this conflict. */
export function contentChoiceForSource(
  conflict: Pick<StitchConflict, 'options'>,
  source: string
): string {
  if (source === 'base') return 'base';
  const opt = conflict.options.find((o) => o.proposedBy.includes(source));
  return opt ? opt.id : 'base';
}

/** Branch ids appearing in any conflict option, in first-seen order. */
export function collectSourceIds(conflicts: Array<Pick<StitchConflict, 'options'>>): string[] {
  const ids: string[] = [];
  for (const c of conflicts) {
    for (const o of c.options) {
      for (const id of o.proposedBy) if (!ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

export function getColumnConflicts<T extends StitchConflict>(
  conflicts: T[],
  measureIndex: number
): T[] {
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

/**
 * Determines which pre-rendered whole-score layout (`'base'`, any branch id, or `'extra'`)
 * already contains the 100% exact native MuseScore engraving for ALL staves in a measure column.
 */
export function resolveColumnSource(
  columnConflicts: Array<Pick<StitchConflict, 'id' | 'options'>>,
  resolutions: ConflictResolutionMap,
  sourceIds?: string[]
): ColumnSourceMatch {
  if (columnConflicts.length === 0) return { source: 'base' };

  const sources = sourceIds ?? collectSourceIds(columnConflicts);
  const eff = columnConflicts.map((c) => ({ c, eff: normalizeChoice(c, resolutions[c.id]) }));

  if (eff.every((e) => e.eff === 'base')) return { source: 'base' };
  for (const s of sources) {
    if (eff.every((e) => e.eff === contentChoiceForSource(e.c, s))) return { source: s };
  }

  const extraResolutions: ConflictResolutionMap = {};
  for (const e of eff) {
    if (e.eff !== 'base') extraResolutions[e.c.id] = e.eff;
  }
  return {
    source: 'extra',
    extraKey: JSON.stringify(extraResolutions),
    extraResolutions,
  };
}

/**
 * Enumerates all cross-staff overlap combinations (measure columns where >= 2 staves have
 * overlapping conflicts) NOT already covered by Base or any single branch render.
 * Pre-rendering these few extra layouts once keeps Horizontal mode 0ms for every state.
 */
export function enumerateCrossStaffExtraCombos(
  conflicts: StitchConflict[],
  measureCount: number,
  maxExtras = 16,
  sourceIds?: string[]
): CrossStaffExtraCombo[] {
  const sources = sourceIds ?? collectSourceIds(conflicts);
  const seenGroups = new Set<string>();
  const extrasByKey = new Map<string, ConflictResolutionMap>();

  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    if (col.length < 2) continue;

    const groupSig = col.map((c) => c.id).join('|');
    if (seenGroups.has(groupSig)) continue;
    seenGroups.add(groupSig);

    let tuples: ConflictResolutionMap[] = [{}];
    for (const c of col) {
      const nextTuples: ConflictResolutionMap[] = [];
      for (const o of c.options) {
        for (const t of tuples) nextTuples.push({ ...t, [c.id]: o.id });
      }
      tuples = nextTuples;
      if (tuples.length > 256) break;
    }

    for (const tuple of tuples) {
      const match = resolveColumnSource(col, tuple, sources);
      if (match.source === 'extra' && match.extraKey && match.extraResolutions) {
        if (!extrasByKey.has(match.extraKey) && extrasByKey.size < maxExtras) {
          extrasByKey.set(match.extraKey, match.extraResolutions);
        }
      }
    }
  }

  return [...extrasByKey.entries()].map(([key, resolutions]) => ({ key, resolutions }));
}
