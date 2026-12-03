export interface UnpackedScore {
  /** Primary .mscx path inside the archive (e.g. "score.mscx") */
  scoreFilename: string;
  /** Raw UTF-8 XML of the primary .mscx score */
  mscx: string;
  /** META-INF/container.xml if present */
  containerXml?: string;
  /** Non-ephemeral auxiliary files (styles, images, linked parts, etc.) */
  auxiliaryFiles: Record<string, Uint8Array>;
  /** Ephemeral UI/audio cache files ignored in semantic diffs */
  ephemeralFiles: Record<string, Uint8Array>;
}

export interface StaffInfo {
  id: string;
  partName: string;
  shortName: string;
  staffIndexInPart: number;
  partStaffCount: number;
  displayName: string;
}

export interface MeasureSummary {
  staffId: string;
  measureIndex: number;
  measureNumber: number;
  eid?: string;
  canonicalXml: string;
  rawXml: string;
  notesSummary: string;
  hasCrossMeasureSpanner: boolean;
}

export interface MetadataChange {
  key: string;
  base: string;
  target: string;
}

export interface MeasureDiffItem {
  staffId: string;
  staffName: string;
  measureIndex: number;
  measureNumber: number;
  kind: 'modified' | 'added' | 'removed';
  baseSummary?: string;
  targetSummary?: string;
  baseXml?: string;
  targetXml?: string;
}

export interface ScoreDiffResult {
  staves: StaffInfo[];
  metadataChanges: MetadataChange[];
  measureChanges: MeasureDiffItem[];
  totalMeasuresBase: number;
  totalMeasuresTarget: number;
}

/**
 * Identifier of the chosen option: `'base'` (main / original) or the id of a branch input
 * (e.g. `'ours'`, `'theirs'`, `'branch:work/alice'`).
 */
export type ConflictChoice = string;

export type ReviewChangeType =
  | 'ours-only'
  | 'theirs-only'
  | 'both-identical'
  | 'conflict';

/** One branch participating in an N-way merge against a shared base (`main`). */
export interface BranchMergeInput {
  /** Stable option id, e.g. "ours" or "branch:work/alice" */
  id: string;
  /** Display label in UI cards & score overlays, e.g. "Alice" */
  label: string;
  /** Current MSCX XML on this branch */
  mscx: string;
}

/** One selectable choice for a conflict (a distinct proposal or the base). */
export interface MergeOption {
  /** `'base'` or the id of the first branch proposing this content */
  id: string;
  label: string;
  summary: string;
  xml: string;
  /** Ids of every branch proposing this exact content (empty for the base option) */
  proposedBy: string[];
}

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'text' | 'metadata';
  /** Whether only one collaborator changed this item or both changed it (3-way conflict) */
  changeType: ReviewChangeType;
  /** Selectable choices: distinct branch proposals first, `'base'` last */
  options: MergeOption[];
  /** Ids of all branches that changed this item relative to base */
  proposedBy: string[];
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
  /** Inclusive end measure index (0-based) for multi-measure phrases; equals measureIndex for 1 bar */
  endMeasureIndex?: number;
  /** Inclusive end measure number (1-based) for multi-measure phrases */
  endMeasureNumber?: number;
  textStyle?: string;
  metaKey?: string;
  description: string;
  baseSummary: string;
  oursSummary: string;
  theirsSummary: string;
  baseXml: string;
  oursXml: string;
  theirsXml: string;
  warnings: string[];
}

export interface MergeResult {
  status: 'clean' | 'pending-review';
  /** Merged MSCX starting from Base with all explicit resolutions applied */
  mergedMscx: string;
  /** Every proposed change requiring manual review (1-sided or 3-way conflict) */
  conflicts: MergeConflict[];
  warnings: string[];
  staves: StaffInfo[];
  measureCount: number;
  /** Branches that participated in this merge, in input order */
  branches: Array<{ id: string; label: string }>;
}

export type ConflictResolutionMap = Record<string, ConflictChoice>;
