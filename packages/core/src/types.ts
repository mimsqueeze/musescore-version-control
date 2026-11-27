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

export type ConflictChoice = 'ours' | 'theirs' | 'base';

export type ReviewChangeType =
  | 'ours-only'
  | 'theirs-only'
  | 'both-identical'
  | 'conflict';

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'text' | 'metadata';
  /** Whether only one collaborator changed this item or both changed it (3-way conflict) */
  changeType: ReviewChangeType;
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
}

export type ConflictResolutionMap = Record<string, ConflictChoice>;
