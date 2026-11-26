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

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'text' | 'metadata';
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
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

export interface AutoMergedChange {
  id: string;
  source: 'ours' | 'theirs' | 'both-identical';
  kind: 'measure' | 'voice' | 'text' | 'metadata';
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
  textStyle?: string;
  summary: string;
}

export interface MergeResult {
  status: 'clean' | 'conflicts';
  /** Final merged MSCX (if conflicts exist, unresolved conflicts default to ours until resolved) */
  mergedMscx: string;
  autoMerged: AutoMergedChange[];
  conflicts: MergeConflict[];
  warnings: string[];
  staves: StaffInfo[];
  measureCount: number;
}

export type ConflictResolutionMap = Record<string, ConflictChoice>;
