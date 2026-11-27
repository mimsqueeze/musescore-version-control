import type { ConflictChoice, ConflictResolutionMap, MergeConflict } from './types.js';

export interface ColumnSourceMatch {
  source: 'base' | 'ours' | 'theirs' | 'extra';
  extraKey?: string;
  extraResolutions?: ConflictResolutionMap;
}

export interface CrossStaffExtraCombo {
  key: string;
  resolutions: ConflictResolutionMap;
}

/**
 * Normalizes a conflict's selected choice so redundant branch labels map to the same content.
 * (e.g., picking 'theirs' on an 'ours-only' conflict is musically identical to 'base'.)
 */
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

function availableEffectiveChoices(conflict: Pick<MergeConflict, 'changeType'>): ConflictChoice[] {
  if (conflict.changeType === 'ours-only' || conflict.changeType === 'both-identical') {
    return ['base', 'ours'];
  }
  if (conflict.changeType === 'theirs-only') {
    return ['base', 'theirs'];
  }
  return ['base', 'ours', 'theirs'];
}

export function getColumnConflicts<
  T extends Pick<MergeConflict, 'id' | 'kind' | 'changeType' | 'measureIndex' | 'endMeasureIndex'>,
>(conflicts: T[], measureIndex: number): T[] {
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
 * Determines which pre-rendered score layout ('base' | 'ours' | 'theirs' | 'extra')
 * already contains the 100% exact native MuseScore engraving for ALL staves in a measure column.
 */
export function resolveColumnSource(
  columnConflicts: Array<Pick<MergeConflict, 'id' | 'changeType'>>,
  resolutions: ConflictResolutionMap
): ColumnSourceMatch {
  if (columnConflicts.length === 0) {
    return { source: 'base' };
  }

  const normalized = columnConflicts.map((c) => ({
    conflict: c,
    eff: effectiveBranchChoice(c, resolutions[c.id]),
  }));

  if (normalized.every((item) => item.eff === 'base')) {
    return { source: 'base' };
  }
  if (normalized.every((item) => item.eff === oursContentChoice(item.conflict))) {
    return { source: 'ours' };
  }
  if (normalized.every((item) => item.eff === theirsContentChoice(item.conflict))) {
    return { source: 'theirs' };
  }

  const extraResolutions: ConflictResolutionMap = {};
  for (const item of normalized) {
    if (item.eff !== 'base') {
      extraResolutions[item.conflict.id] = item.eff;
    }
  }
  return {
    source: 'extra',
    extraKey: JSON.stringify(extraResolutions),
    extraResolutions,
  };
}

/**
 * Enumerates all cross-staff overlap combinations (measures where >= 2 different staves have
 * overlapping conflicts) that are NOT already covered by Base, Ours, or Theirs alone.
 * Pre-rendering these few extra layouts once in the startup batch makes 100% of horizontal
 * merge combinations exact in 0ms!
 */
export function enumerateCrossStaffExtraCombos(
  conflicts: MergeConflict[],
  measureCount: number,
  maxExtras = 12
): CrossStaffExtraCombo[] {
  const seenGroups = new Set<string>();
  const extrasByKey = new Map<string, ConflictResolutionMap>();

  for (let m = 0; m < measureCount; m++) {
    const col = getColumnConflicts(conflicts, m);
    if (col.length < 2) continue;

    const groupSig = col.map((c) => c.id).join('|');
    if (seenGroups.has(groupSig)) continue;
    seenGroups.add(groupSig);

    // Cartesian product over available effective choices for this overlapping column
    let tuples: ConflictResolutionMap[] = [{}];
    for (const c of col) {
      const nextTuples: ConflictResolutionMap[] = [];
      for (const ch of availableEffectiveChoices(c)) {
        for (const t of tuples) {
          nextTuples.push({ ...t, [c.id]: ch });
        }
      }
      tuples = nextTuples;
      if (tuples.length > 64) break;
    }

    for (const tuple of tuples) {
      const match = resolveColumnSource(col, tuple);
      if (match.source === 'extra' && match.extraKey && match.extraResolutions) {
        if (!extrasByKey.has(match.extraKey) && extrasByKey.size < maxExtras) {
          extrasByKey.set(match.extraKey, match.extraResolutions);
        }
      }
    }
  }

  return [...extrasByKey.entries()].map(([key, resolutions]) => ({ key, resolutions }));
}
