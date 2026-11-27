export type ConflictChoice = 'ours' | 'theirs' | 'base';

export type ReviewChangeType =
  | 'ours-only'
  | 'theirs-only'
  | 'both-identical'
  | 'conflict';

export interface StaffInfo {
  id: string;
  partName: string;
  shortName: string;
  displayName: string;
}

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'text' | 'metadata';
  changeType: ReviewChangeType;
  staffId?: string;
  staffName?: string;
  measureIndex?: number;
  measureNumber?: number;
  endMeasureIndex?: number;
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

export interface HeaderTextBox {
  style: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderedScoreLayout {
  pages: RenderedPage[];
  measures: MeasureBox[];
  headerTexts: HeaderTextBox[];
}

export interface LayoutsBundle {
  base: RenderedScoreLayout;
  ours: RenderedScoreLayout;
  theirs: RenderedScoreLayout;
  /** Pre-rendered cross-staff overlap layouts for 0ms exact horizontal vertical-column stitching */
  extras?: Record<string, RenderedScoreLayout>;
}

export interface MergeSessionState {
  scoreName: string;
  oursLabel: string;
  theirsLabel: string;
  museScoreAvailable: boolean;
  museScoreBin: string | null;
  staves: StaffInfo[];
  measureCount: number;
  conflicts: MergeConflict[];
  warnings: string[];
  resolutions: Record<string, ConflictChoice>;
  remainingConflicts: number;
  savedOutputPath: string | null;
}
