export type ConflictChoice = string;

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

export interface BranchDescriptor {
  id: string;
  label: string;
}

export interface MergeOption {
  id: string;
  label: string;
  summary: string;
  xml: string;
  proposedBy: string[];
}

export interface MergeConflict {
  id: string;
  kind: 'measure' | 'text' | 'metadata';
  changeType: ReviewChangeType;
  options: MergeOption[];
  proposedBy: string[];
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
  /** Rendered layouts keyed by branch id (e.g. 'ours', 'theirs', 'branch:work/alice') */
  branches: Record<string, RenderedScoreLayout>;
  /** Pre-rendered cross-staff overlap layouts for 0ms exact horizontal vertical-column stitching */
  extras?: Record<string, RenderedScoreLayout>;
}

export interface MergeSessionState {
  sessionId: string;
  projectId: string | null;
  scoreName: string;
  baseLabel: string;
  branches: BranchDescriptor[];
  finalizeMode: 'export' | 'publish';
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

// ---------------- Project Hub Types ----------------

export type SyncStatusKind = 'idle' | 'synced' | 'saving' | 'pushing' | 'offline-queued' | 'error';

export interface ProjectSyncStatus {
  kind: SyncStatusKind;
  message: string;
  updatedAt: string;
}

export interface HubBranchInfo {
  name: string;
  label: string;
  owner: string;
  kind: 'personal' | 'draft';
  isCurrent: boolean;
  aheadOfMain: number;
  behindMain: number;
  lastCommitHash: string;
  lastCommitMessage: string;
  lastCommitAt: string;
  changeSummaries: string[];
}

export interface HubCommitInfo {
  hash: string;
  message: string;
  author: string;
  date: string;
}

export interface HubProjectSummary {
  id: string;
  name: string;
  scoreFilename: string;
  repoPath: string;
  remoteUrl: string | null;
  currentBranch: string;
  watching: boolean;
  syncStatus: ProjectSyncStatus;
  activeUnmergedCount: number;
  hasMainUpdate: boolean;
}

export interface HubProjectDetails extends HubProjectSummary {
  mainHeadHash: string;
  activeBranches: HubBranchInfo[];
  allBranches: HubBranchInfo[];
  canQuickPublish: boolean;
  quickPublishBranch: string | null;
  mainHistory: HubCommitInfo[];
}

export interface HubStatusResponse {
  username: string;
  ghAuthenticated: boolean;
  museScoreAvailable: boolean;
  workspaceDir: string;
  projects: HubProjectSummary[];
}
