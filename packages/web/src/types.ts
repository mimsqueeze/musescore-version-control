export type ConflictChoice = 'ours' | 'theirs' | 'base';

export interface StaffInfo {
  id: string;
  partName: string;
  shortName: string;
  displayName: string;
}

export interface AutoMergedChange {
  id: string;
  source: 'ours' | 'theirs' | 'both-identical';
  kind: 'measure' | 'voice' | 'metadata';
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
  summary: string;
}

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'metadata';
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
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

export interface StaffBand {
  top: number;
  bottom: number;
}

export interface MeasureBox {
  measureIndex: number;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  staffBands: StaffBand[];
}

export interface RenderedPage {
  page: number;
  viewBox: { x: number; y: number; width: number; height: number };
  svg: string;
}

export interface RenderedScoreLayout {
  pages: RenderedPage[];
  measures: MeasureBox[];
}

export interface MergeSessionState {
  scoreName: string;
  oursLabel: string;
  theirsLabel: string;
  museScoreAvailable: boolean;
  museScoreBin: string | null;
  staves: StaffInfo[];
  measureCount: number;
  autoMerged: AutoMergedChange[];
  conflicts: MergeConflict[];
  warnings: string[];
  resolutions: Record<string, ConflictChoice>;
  remainingConflicts: number;
  savedOutputPath: string | null;
}
