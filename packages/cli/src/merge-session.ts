import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildContinuousScore,
  buildMeasureExcerpt,
  enumerateCrossStaffExtraCombos,
  mergeBranches,
  packMscz,
  type BranchMergeInput,
  type ConflictResolutionMap,
  type MergeResult,
} from '@musescore-vcs/core';
import {
  isLayoutCached,
  preRenderLayoutsBatch,
  renderMscxToSvg,
  renderScoreWithLayout,
  type RenderedScoreLayout,
} from './musescore.js';

export interface MergeSessionConfig {
  sessionId?: string;
  projectId?: string;
  scoreName: string;
  baseLabel?: string;
  baseMscx: string;
  branches: BranchMergeInput[];
  resolutions: ConflictResolutionMap;
  outputPath: string;
  finalizeMode?: 'export' | 'publish';
  onFinalize?: (mergedMscx: string, resolutions: ConflictResolutionMap) => Promise<string>;
}

export interface LayoutsBundleResponse {
  base: RenderedScoreLayout;
  branches: Record<string, RenderedScoreLayout>;
  extras?: Record<string, RenderedScoreLayout>;
}

/**
 * Encapsulates an active 1..N-branch visual merge session (analysis, pre-rendered
 * continuous & page SVG bundles, cross-staff stitching extras, prefetching, and finalization).
 */
export class MergeSessionController {
  readonly sessionId: string;
  readonly projectId?: string;
  readonly config: MergeSessionConfig;
  readonly initialAnalysis: MergeResult;
  readonly baseLabel: string;
  readonly finalizeMode: 'export' | 'publish';

  private readonly museScoreBin: string | null;
  private readonly continuousBaseMscx: string;
  private readonly continuousBranchMscx: Map<string, string>;
  private readonly branchMscxById: Map<string, string>;
  private readonly continuousExtraEntries: Array<{ key: string; mscx: string }>;
  private readonly continuousBundleReady: Promise<void>;
  private pageBundleReady: Promise<void> | null = null;
  private savedOutputPath: string | null = null;

  constructor(config: MergeSessionConfig, museScoreBin: string | null) {
    this.sessionId = config.sessionId ?? `session-${Date.now()}`;
    this.projectId = config.projectId;
    this.config = config;
    this.baseLabel = config.baseLabel ?? 'Base';
    this.finalizeMode = config.finalizeMode ?? 'export';
    this.museScoreBin = museScoreBin;

    this.initialAnalysis = mergeBranches(config.baseMscx, config.branches);
    this.branchMscxById = new Map(config.branches.map((b) => [b.id, b.mscx]));

    this.continuousBaseMscx = buildContinuousScore(config.baseMscx);
    this.continuousBranchMscx = new Map(
      config.branches.map((b) => [b.id, buildContinuousScore(b.mscx)])
    );

    const sourceIds = config.branches.map((b) => b.id);
    const continuousExtraCombos = enumerateCrossStaffExtraCombos(
      this.initialAnalysis.conflicts,
      this.initialAnalysis.measureCount,
      16,
      sourceIds
    );

    this.continuousExtraEntries = continuousExtraCombos.map((combo) => {
      const merged = mergeBranches(config.baseMscx, config.branches, combo.resolutions).mergedMscx;
      return {
        key: combo.key,
        mscx: buildContinuousScore(merged),
      };
    });

    this.continuousBundleReady = museScoreBin
      ? preRenderLayoutsBatch(
          [
            this.continuousBaseMscx,
            ...config.branches.map((b) => this.continuousBranchMscx.get(b.id)!),
            ...this.continuousExtraEntries.map((e) => e.mscx),
          ],
          'high'
        ).catch(() => {})
      : Promise.resolve();
  }

  private ensurePageBundleReady(): Promise<void> {
    if (!this.museScoreBin) return Promise.resolve();
    if (!this.pageBundleReady) {
      const firstConflictId = this.initialAnalysis.conflicts[0]?.id;
      const startupCandidates = firstConflictId
        ? this.buildPrefetchCandidates('page', this.config.resolutions, [firstConflictId])
        : [];
      this.pageBundleReady = preRenderLayoutsBatch(
        [
          this.config.baseMscx,
          ...this.config.branches.map((b) => b.mscx),
          ...startupCandidates,
        ],
        'high'
      ).catch(() => {});
    }
    return this.pageBundleReady;
  }

  buildPrefetchCandidates(
    mode: 'continuous' | 'page',
    baseResolutions: ConflictResolutionMap,
    conflictIds: string[]
  ): string[] {
    const out: string[] = [];
    for (const cid of conflictIds) {
      const conflict = this.initialAnalysis.conflicts.find((c) => c.id === cid);
      if (!conflict) continue;

      for (const opt of conflict.options) {
        if ((baseResolutions[cid] ?? 'base') === opt.id) continue;
        const candidateRes: ConflictResolutionMap = { ...baseResolutions, [cid]: opt.id };
        const merged = mergeBranches(
          this.config.baseMscx,
          this.config.branches,
          candidateRes
        ).mergedMscx;
        out.push(mode === 'continuous' ? buildContinuousScore(merged) : merged);
      }
    }
    return out;
  }

  getState() {
    const preview = mergeBranches(
      this.config.baseMscx,
      this.config.branches,
      this.config.resolutions
    );
    return {
      sessionId: this.sessionId,
      projectId: this.projectId ?? null,
      scoreName: this.config.scoreName,
      baseLabel: this.baseLabel,
      branches: this.config.branches.map((b) => ({ id: b.id, label: b.label })),
      finalizeMode: this.finalizeMode,
      museScoreAvailable: Boolean(this.museScoreBin),
      museScoreBin: this.museScoreBin,
      staves: this.initialAnalysis.staves,
      measureCount: this.initialAnalysis.measureCount,
      conflicts: this.initialAnalysis.conflicts,
      warnings: this.initialAnalysis.warnings,
      resolutions: this.config.resolutions,
      remainingConflicts: preview.conflicts.length,
      savedOutputPath: this.savedOutputPath,
    };
  }

  applyResolutions(resolutions: ConflictResolutionMap) {
    this.config.resolutions = { ...this.config.resolutions, ...resolutions };
    const preview = mergeBranches(
      this.config.baseMscx,
      this.config.branches,
      this.config.resolutions
    );
    return {
      ok: true,
      resolutions: this.config.resolutions,
      remainingConflicts: preview.conflicts.length,
      status: preview.status,
    };
  }

  reset() {
    this.config.resolutions = {};
    this.savedOutputPath = null;
    return {
      ok: true,
      resolutions: this.config.resolutions,
      remainingConflicts: this.initialAnalysis.conflicts.length,
      savedOutputPath: null,
    };
  }

  async getLayoutsBundle(mode: 'continuous' | 'page'): Promise<LayoutsBundleResponse> {
    if (mode === 'page') {
      await this.ensurePageBundleReady();
      const [base, ...branchLayouts] = await Promise.all([
        renderScoreWithLayout(this.config.baseMscx),
        ...this.config.branches.map((b) => renderScoreWithLayout(b.mscx)),
      ]);
      const branches: Record<string, RenderedScoreLayout> = {};
      for (let i = 0; i < this.config.branches.length; i++) {
        branches[this.config.branches[i].id] = branchLayouts[i];
      }
      return { base, branches };
    }

    await this.continuousBundleReady;
    const [base, ...rest] = await Promise.all([
      renderScoreWithLayout(this.continuousBaseMscx),
      ...this.config.branches.map((b) =>
        renderScoreWithLayout(this.continuousBranchMscx.get(b.id)!)
      ),
      ...this.continuousExtraEntries.map((e) => renderScoreWithLayout(e.mscx)),
    ]);

    const branchCount = this.config.branches.length;
    const branches: Record<string, RenderedScoreLayout> = {};
    for (let i = 0; i < branchCount; i++) {
      branches[this.config.branches[i].id] = rest[i];
    }
    const extras: Record<string, RenderedScoreLayout> = {};
    for (let i = 0; i < this.continuousExtraEntries.length; i++) {
      extras[this.continuousExtraEntries[i].key] = rest[branchCount + i];
    }
    return { base, branches, extras };
  }

  queuePrefetch(
    mode: 'continuous' | 'page',
    resolutions: ConflictResolutionMap | undefined,
    conflictIds: string[]
  ): number {
    if (!this.museScoreBin) return 0;
    const baseRes = resolutions ?? this.config.resolutions;
    const candidates = this.buildPrefetchCandidates(mode, baseRes, conflictIds.slice(0, 3)).filter(
      (mscx) => !isLayoutCached(mscx)
    );
    if (candidates.length > 0) {
      void preRenderLayoutsBatch(candidates, 'low').catch(() => {});
    }
    return candidates.length;
  }

  resolveSourceMscx(version: string, overrideResolutions?: ConflictResolutionMap): string | null {
    if (version === 'base') return this.config.baseMscx;
    if (this.branchMscxById.has(version)) return this.branchMscxById.get(version)!;
    if (version === 'merged') {
      return mergeBranches(
        this.config.baseMscx,
        this.config.branches,
        overrideResolutions ?? this.config.resolutions
      ).mergedMscx;
    }
    return null;
  }

  async renderLayout(
    version: string,
    mode: 'continuous' | 'page',
    overrideResolutions?: ConflictResolutionMap
  ): Promise<RenderedScoreLayout | null> {
    const sourceMscx = this.resolveSourceMscx(version, overrideResolutions);
    if (!sourceMscx) return null;
    const forMode = mode === 'continuous' ? buildContinuousScore(sourceMscx) : sourceMscx;
    return renderScoreWithLayout(forMode);
  }

  async renderSvg(
    version: string,
    options: { staffId?: string; measure?: number; context?: number }
  ): Promise<string | null> {
    const sourceMscx = this.resolveSourceMscx(version);
    if (!sourceMscx) return null;
    const mscxToRender =
      options.measure !== undefined
        ? buildMeasureExcerpt(sourceMscx, {
            staffId: options.staffId,
            startMeasure: Math.max(0, options.measure - (options.context ?? 0)),
            endMeasure: options.measure + (options.context ?? 0),
          })
        : sourceMscx;
    return renderMscxToSvg(mscxToRender);
  }

  async finalize(): Promise<{ ok: true; outputPath: string }> {
    const finalMerge = mergeBranches(
      this.config.baseMscx,
      this.config.branches,
      this.config.resolutions
    );
    if (finalMerge.status !== 'clean') {
      throw new Error(`${finalMerge.conflicts.length} conflict(s) still unresolved.`);
    }

    let writtenPath: string;
    if (this.config.onFinalize) {
      writtenPath = await this.config.onFinalize(finalMerge.mergedMscx, this.config.resolutions);
    } else {
      const scoreFilename = this.config.scoreName.replace(/\.mscz$/i, '.mscx');
      const msczBytes = packMscz(
        {
          scoreFilename,
          mscx: finalMerge.mergedMscx,
          auxiliaryFiles: {},
          ephemeralFiles: {},
        },
        { includeEphemeral: false }
      );
      await fs.mkdir(path.dirname(this.config.outputPath), { recursive: true });
      await fs.writeFile(this.config.outputPath, msczBytes);
      writtenPath = this.config.outputPath;
    }

    this.savedOutputPath = writtenPath;
    return { ok: true, outputPath: writtenPath };
  }
}
