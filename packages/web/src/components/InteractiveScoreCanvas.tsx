import { useEffect, useMemo, useRef } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import { extractSvgInnerMarkup, tintMuseScoreSvg } from './MeasureCropSvg.tsx';
import {
  buildStitchedContinuousScore,
  type StitchedContinuousScore,
} from '../utils/stitching.ts';
import type {
  ConflictChoice,
  HeaderTextBox,
  LayoutsBundle,
  MeasureBox,
  MergeConflict,
  RenderedScoreLayout,
  StaffInfo,
} from '../types.ts';

export const ARCHIVAL_PAPER = '#f8f4e8';
export const MIN_SCORE_ZOOM = 0.35;
export const MAX_SCORE_ZOOM = 1.8;

interface InteractiveScoreCanvasProps {
  bundle: LayoutsBundle | null;
  /** Exact natively re-engraved MuseScore layout for the current resolutions, once ready */
  exactLayout: RenderedScoreLayout | null;
  polishing: boolean;
  bundleError: string | null;
  layoutMode: 'continuous' | 'page';
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  staves: StaffInfo[];
  conflicts: MergeConflict[];
  resolutions: Record<string, ConflictChoice>;
  selectedConflictId: string | null;
  oursLabel: string;
  theirsLabel: string;
  isDark: boolean;
  museScoreAvailable: boolean;
  onSelectConflict: (conflictId: string) => void;
}

function getBoxVisuals(
  conflict: MergeConflict,
  choice: ConflictChoice | undefined,
  targetLabel: string,
  oursLabel: string,
  theirsLabel: string
) {
  const oursTag = oursLabel.toUpperCase();
  const theirsTag = theirsLabel.toUpperCase();

  let fill = 'rgba(217, 119, 6, 0.13)';
  let stroke = '#b45309';
  let badgeBg = '#92400e';
  let badgeText = `3-WAY · ${targetLabel}`;

  if (!choice) {
    if (conflict.changeType === 'ours-only') {
      fill = 'rgba(79, 70, 229, 0.10)';
      stroke = '#4338ca';
      badgeBg = '#3730a3';
      badgeText = `${oursTag} · ${targetLabel}`;
    } else if (conflict.changeType === 'theirs-only') {
      fill = 'rgba(13, 148, 136, 0.11)';
      stroke = '#0f766e';
      badgeBg = '#115e59';
      badgeText = `${theirsTag} · ${targetLabel}`;
    } else if (conflict.changeType === 'both-identical') {
      fill = 'rgba(147, 51, 234, 0.10)';
      stroke = '#7e22ce';
      badgeBg = '#6b21a8';
      badgeText = `REVIEW · ${targetLabel}`;
    }
  } else if (choice === 'ours') {
    fill = 'rgba(79, 70, 229, 0.06)';
    stroke = '#4338ca';
    badgeBg = '#3730a3';
    badgeText = `✓ ${oursTag} · ${targetLabel}`;
  } else if (choice === 'theirs') {
    fill = 'rgba(13, 148, 136, 0.07)';
    stroke = '#0f766e';
    badgeBg = '#115e59';
    badgeText = `✓ ${theirsTag} · ${targetLabel}`;
  } else if (choice === 'base') {
    fill = 'rgba(120, 113, 108, 0.07)';
    stroke = '#57534e';
    badgeBg = '#44403c';
    badgeText = `✓ BASE · ${targetLabel}`;
  }

  return { fill, stroke, badgeBg, badgeText };
}

export function InteractiveScoreCanvas({
  bundle,
  exactLayout,
  polishing,
  bundleError,
  layoutMode,
  zoom,
  onZoomChange,
  staves,
  conflicts,
  resolutions,
  selectedConflictId,
  oursLabel,
  theirsLabel,
  isDark,
  museScoreAvailable,
  onSelectConflict,
}: InteractiveScoreCanvasProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  const stitchedRef = useRef<StitchedContinuousScore | null>(null);
  const displayLayoutRef = useRef<RenderedScoreLayout | null>(null);
  zoomRef.current = zoom;

  const isContinuous = layoutMode === 'continuous';

  // Pre-extract inner SVG markup once per bundle load (0ms work on subsequent conflict clicks)
  const pageInners = useMemo(() => {
    if (!bundle) return null;
    const continuousBySource = new Map<string, string>();
    if (bundle.base.pages[0]) {
      continuousBySource.set('base', extractSvgInnerMarkup(bundle.base.pages[0].svg, true, false));
    }
    if (bundle.ours.pages[0]) {
      continuousBySource.set('ours', extractSvgInnerMarkup(bundle.ours.pages[0].svg, true, false));
    }
    if (bundle.theirs.pages[0]) {
      continuousBySource.set(
        'theirs',
        extractSvgInnerMarkup(bundle.theirs.pages[0].svg, true, false)
      );
    }
    if (bundle.extras) {
      for (const [k, layout] of Object.entries(bundle.extras)) {
        if (layout.pages[0]) {
          continuousBySource.set(
            `extra:${k}`,
            extractSvgInnerMarkup(layout.pages[0].svg, true, false)
          );
        }
      }
    }

    return {
      base: bundle.base.pages.map((p) => extractSvgInnerMarkup(p.svg, true, false)),
      oursText: bundle.ours.pages.map((p) => extractSvgInnerMarkup(p.svg, true, false)),
      theirsText: bundle.theirs.pages.map((p) => extractSvgInnerMarkup(p.svg, true, false)),
      oursMeasures: bundle.ours.pages.map((p) => extractSvgInnerMarkup(p.svg, true, true)),
      theirsMeasures: bundle.theirs.pages.map((p) => extractSvgInnerMarkup(p.svg, true, true)),
      continuousBySource,
    };
  }, [bundle]);

  // 0ms exact vertical-column stitched horizontal score (when in continuous mode & all columns covered)
  const stitched = useMemo(() => {
    if (!isContinuous || !bundle || exactLayout) return null;
    return buildStitchedContinuousScore(bundle, conflicts, resolutions);
  }, [isContinuous, bundle, exactLayout, conflicts, resolutions]);
  stitchedRef.current = stitched;

  // Display exact natively re-engraved layout when ready; otherwise show Base + 0ms clean patches
  const displayLayout = exactLayout ?? bundle?.base ?? null;
  displayLayoutRef.current = displayLayout;
  const usingExactLayout = Boolean(exactLayout);

  const tintedDisplayPages = useMemo(() => {
    if (!displayLayout || stitched) return [];
    return displayLayout.pages.map((p) => tintMuseScoreSvg(p.svg, ARCHIVAL_PAPER));
  }, [displayLayout, stitched]);

  // Apply cursor-anchored scroll adjustment right after zoom renders
  useEffect(() => {
    const pending = pendingScrollRef.current;
    const container = scrollContainerRef.current;
    if (pending && container) {
      container.scrollLeft = pending.left;
      container.scrollTop = pending.top;
      pendingScrollRef.current = null;
    }
  }, [zoom]);

  // Intercept Ctrl+Wheel / trackpad pinch & Ctrl+/-/0 inside the sheet music box
  // so zooming scales ONLY the sheet music canvas (toward the cursor!) without zooming the browser page
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    function handleWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();

      const oldZoom = zoomRef.current;
      // Smooth proportional zoom factor (works cleanly for both discrete mouse wheel & trackpad pinch)
      const factor = Math.exp(-e.deltaY * 0.0022);
      const nextZoom = Math.min(
        MAX_SCORE_ZOOM,
        Math.max(MIN_SCORE_ZOOM, Math.round(oldZoom * factor * 100) / 100)
      );
      if (nextZoom === oldZoom) return;

      const rect = container!.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const ratio = nextZoom / oldZoom;

      pendingScrollRef.current = {
        left: Math.max(0, (container!.scrollLeft + pointerX) * ratio - pointerX),
        top: Math.max(0, (container!.scrollTop + pointerY) * ratio - pointerY),
      };

      onZoomChange(nextZoom);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        onZoomChange(
          Math.min(MAX_SCORE_ZOOM, Math.round((zoomRef.current + 0.1) * 100) / 100)
        );
      } else if (e.key === '-') {
        e.preventDefault();
        onZoomChange(
          Math.max(MIN_SCORE_ZOOM, Math.round((zoomRef.current - 0.1) * 100) / 100)
        );
      } else if (e.key === '0') {
        e.preventDefault();
        onZoomChange(layoutMode === 'continuous' ? 0.85 : 1);
      }
    }

    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('keydown', handleKeyDown);
    return () => {
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('keydown', handleKeyDown);
    };
  }, [onZoomChange, layoutMode]);

  // Smoothly scroll the score viewport to center the selected conflict in BOTH Horizontal & Page views
  useEffect(() => {
    if (!bundle || !selectedConflictId) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const conflict = conflicts.find((c) => c.id === selectedConflictId);
    if (!conflict) return;

    if (layoutMode === 'continuous') {
      const activeStitched = stitchedRef.current;
      const measuresSource = activeStitched?.measures ?? bundle.base.measures;
      const totalW = activeStitched?.totalWidth ?? bundle.base.pages[0]?.viewBox.width ?? 0;
      if (totalW <= 0) return;

      let targetCenterX = 0;
      if (conflict.kind === 'measure' && conflict.measureIndex !== undefined) {
        const startBox = measuresSource.find((m) => m.measureIndex === conflict.measureIndex);
        const endBox = measuresSource.find(
          (m) => m.measureIndex === (conflict.endMeasureIndex ?? conflict.measureIndex)
        );
        if (startBox && endBox) {
          targetCenterX = (startBox.x + endBox.x + endBox.width) / 2;
        }
      } else if (conflict.kind === 'text' && conflict.textStyle) {
        const hBox = bundle.base.headerTexts.find((h) => h.style === conflict.textStyle);
        if (hBox) targetCenterX = hBox.x + hBox.width / 2;
      }

      const ratio = targetCenterX / totalW;
      const scrollTarget = Math.max(
        0,
        ratio * container.scrollWidth - container.clientWidth * 0.42
      );
      container.scrollTo({ left: scrollTarget, behavior: 'smooth' });
      return;
    }

    // Page mode: locate the conflict's target page & exact staff band vertically (and horizontally if zoomed)
    const raf = window.requestAnimationFrame(() => {
      const layout = displayLayoutRef.current ?? bundle.base;
      let targetPage = 0;
      let targetX = 0;
      let targetY = 0;
      let found = false;

      if (conflict.kind === 'measure' && conflict.measureIndex !== undefined) {
        const startBox = layout.measures.find((m) => m.measureIndex === conflict.measureIndex);
        if (startBox) {
          targetPage = startBox.page;
          const sIdx = staves.findIndex((s) => s.id === conflict.staffId);
          const band = startBox.staffBands[sIdx >= 0 ? sIdx : 0] ?? startBox.staffBands[0];
          targetX = startBox.x + startBox.width / 2;
          targetY = band ? (band.top + band.bottom) / 2 : startBox.y + startBox.height / 2;
          found = true;
        }
      } else if (conflict.kind === 'text' && conflict.textStyle) {
        const hBox = layout.headerTexts.find((h) => h.style === conflict.textStyle);
        if (hBox) {
          targetPage = hBox.page;
          targetX = hBox.x + hBox.width / 2;
          targetY = hBox.y + hBox.height / 2;
          found = true;
        }
      }

      if (!found) return;
      const pageMeta = layout.pages.find((p) => p.page === targetPage);
      const pageEl = container.querySelector<HTMLElement>(`[data-page-index="${targetPage}"]`);
      if (!pageMeta || !pageEl || pageMeta.viewBox.height <= 0 || pageMeta.viewBox.width <= 0) {
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const pageRect = pageEl.getBoundingClientRect();
      const pageTopInScroll = pageRect.top - containerRect.top + container.scrollTop;
      const pageLeftInScroll = pageRect.left - containerRect.left + container.scrollLeft;

      const yRatio = (targetY - pageMeta.viewBox.y) / pageMeta.viewBox.height;
      const xRatio = (targetX - pageMeta.viewBox.x) / pageMeta.viewBox.width;

      const scrollTop = Math.max(
        0,
        pageTopInScroll + yRatio * pageEl.clientHeight - container.clientHeight * 0.42
      );
      const scrollLeft =
        container.scrollWidth > container.clientWidth
          ? Math.max(
              0,
              pageLeftInScroll + xRatio * pageEl.clientWidth - container.clientWidth * 0.5
            )
          : 0;

      container.scrollTo({ top: scrollTop, left: scrollLeft, behavior: 'smooth' });
    });

    return () => window.cancelAnimationFrame(raf);
  }, [selectedConflictId, layoutMode, bundle, conflicts, staves]);

  const staffIndexById = new Map(staves.map((s, idx) => [s.id, idx]));

  return (
    <div
      ref={scrollContainerRef}
      tabIndex={0}
      className="score-scroll min-h-0 flex-1 overflow-auto px-6 py-4 outline-none"
    >
      {!museScoreAvailable ? (
        <div
          className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 p-10 text-sm text-stone-600"
          style={{ backgroundColor: ARCHIVAL_PAPER }}
        >
          <Music2 className="h-5 w-5" />
          <span>Install MuseScore Studio 4 to enable full-score overlays.</span>
        </div>
      ) : bundleError ? (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-6 text-sm text-rose-800">
          {bundleError}
        </div>
      ) : !bundle || !pageInners || !displayLayout ? (
        <div
          className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-xl border border-stone-300/80 p-8 text-stone-600 shadow-sm"
          style={{ backgroundColor: ARCHIVAL_PAPER }}
        >
          <Loader2 className="h-6 w-6 animate-spin text-stone-700" />
          <span className="font-serif text-base font-medium text-stone-800">
            Engraving {isContinuous ? 'horizontal' : 'page'} score with MuseScore Studio 4...
          </span>
        </div>
      ) : (
        (() => {
          const activeMeasureMap = new Map(
            (stitched ? stitched.measures : displayLayout.measures).map((m) => [m.measureIndex, m])
          );
          const activeHeaderMap = new Map(
            displayLayout.headerTexts.map((h) => [h.style, h])
          );

          const measureMaps: Record<ConflictChoice, Map<number, MeasureBox>> = {
            base: new Map(bundle.base.measures.map((m) => [m.measureIndex, m])),
            ours: new Map(bundle.ours.measures.map((m) => [m.measureIndex, m])),
            theirs: new Map(bundle.theirs.measures.map((m) => [m.measureIndex, m])),
          };

          const headerMaps: Record<ConflictChoice, Map<string, HeaderTextBox>> = {
            base: new Map(bundle.base.headerTexts.map((h) => [h.style, h])),
            ours: new Map(bundle.ours.headerTexts.map((h) => [h.style, h])),
            theirs: new Map(bundle.theirs.headerTexts.map((h) => [h.style, h])),
          };

          const measureConflicts = conflicts.filter(
            (c) =>
              c.kind === 'measure' && c.measureIndex !== undefined && c.staffId !== undefined
          );
          const textConflicts = conflicts.filter(
            (c) => c.kind === 'text' && c.textStyle !== undefined
          );

          function buildRectFromMeasureBox(mBox: MeasureBox | undefined, staffId: string) {
            if (!mBox) return null;
            const sIdx = staffIndexById.get(staffId) ?? 0;
            const bands = mBox.staffBands;
            const band = bands[sIdx] ?? bands[0];
            const prevBand = sIdx > 0 ? bands[sIdx - 1] : undefined;
            const nextBand = sIdx < bands.length - 1 ? bands[sIdx + 1] : undefined;

            const gapAbove = prevBand ? band.top - prevBand.bottom : 9999;
            const gapBelow = nextBand ? nextBand.top - band.bottom : 9999;

            const padTop = Math.min(450, Math.round(gapAbove * 0.47));
            const padBottom = Math.min(470, Math.round(gapBelow * 0.50));
            return {
              page: mBox.page,
              systemY: mBox.y,
              x: mBox.x,
              y: band.top - padTop,
              width: mBox.width,
              height: band.bottom - band.top + padTop + padBottom,
              staffTop: band.top,
              staffBottom: band.bottom,
            };
          }

          function getSingleMeasureRect(
            version: ConflictChoice,
            measureIndex: number,
            staffId: string
          ) {
            return buildRectFromMeasureBox(measureMaps[version].get(measureIndex), staffId);
          }

          function getDisplayMeasureRect(measureIndex: number, staffId: string) {
            return buildRectFromMeasureBox(activeMeasureMap.get(measureIndex), staffId);
          }

          function getConflictMeasureRange(c: MergeConflict): number[] {
            const start = c.measureIndex ?? 0;
            const end = c.endMeasureIndex ?? start;
            const indices: number[] = [];
            for (let m = start; m <= end; m++) indices.push(m);
            return indices;
          }

          function effectiveVersionFor(conflict: MergeConflict): ConflictChoice {
            return resolutions[conflict.id] ?? 'base';
          }

          return (
            <div className={isContinuous ? 'inline-flex flex-col gap-6' : 'space-y-6'}>
              {polishing && (
                <div className="pointer-events-none fixed bottom-4 right-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-stone-400/50 bg-stone-900/85 px-3 py-1 text-[11px] font-medium text-stone-100 shadow-md backdrop-blur">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Aligning exact engraving...
                </div>
              )}

              {displayLayout.pages.map((page, pageIdx) => {
                const useStitched = Boolean(stitched && pageIdx === 0);
                const vb = useStitched
                  ? { x: 0, y: 0, width: stitched!.totalWidth, height: stitched!.totalHeight }
                  : page.viewBox;
                // Keep musical notation scale consistent (~0.075 px/SVG unit at 100% zoom)
                // so trimming excess blank bottom paper makes the card tighter without zooming notes up
                const continuousScale = 0.075 * zoom;
                const continuousHeightPx = Math.max(
                  260,
                  Math.round(vb.height * continuousScale)
                );
                const continuousWidthPx = Math.max(
                  640,
                  Math.round(vb.width * continuousScale)
                );
                const pageWidthPx = Math.round(920 * zoom);

                const firstStripHeaderVer: ConflictChoice =
                  stitched?.firstStripSourceKey === 'ours'
                    ? 'ours'
                    : stitched?.firstStripSourceKey === 'theirs'
                      ? 'theirs'
                      : 'base';
                const topStaffTopY = stitched?.measures[0]?.staffBands[0]?.top ?? 1800;

                return (
                  <div
                    key={`${layoutMode}-${page.page}`}
                    data-page-index={page.page}
                    className={`relative overflow-hidden rounded-xl border ${
                      isContinuous ? '' : 'mx-auto'
                    } ${
                      isDark
                        ? 'border-stone-700/80 shadow-[0_16px_44px_-12px_rgba(0,0,0,0.6)]'
                        : 'border-stone-300/90 shadow-[0_12px_36px_-12px_rgba(41,37,36,0.18),0_2px_6px_rgba(41,37,36,0.06)]'
                    }`}
                    style={{
                      backgroundColor: ARCHIVAL_PAPER,
                      ...(isContinuous
                        ? { width: `${continuousWidthPx}px`, height: `${continuousHeightPx}px` }
                        : { width: `${pageWidthPx}px`, maxWidth: 'none' }),
                    }}
                  >
                    {/* Base Sheet Music Layer:
                        - Stitched Horizontal Mode: 0ms exact native vertical-column strips edge-to-edge
                        - Page Mode / Exact Fallback: tinted full-page MuseScore SVG */}
                    {useStitched ? (
                      <svg
                        viewBox={`0 0 ${vb.width} ${vb.height}`}
                        className="h-full w-full select-none"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <rect
                          x={0}
                          y={0}
                          width={vb.width}
                          height={vb.height}
                          fill={ARCHIVAL_PAPER}
                        />
                        {stitched!.runs.map((run, rIdx) => {
                          // Add 1.5 SVG-unit (~0.03px) right bleed on non-final runs to prevent
                          // subpixel anti-aliasing hairline gaps across the 5 horizontal staff lines
                          const bleed = rIdx < stitched!.runs.length - 1 ? 1.5 : 0;
                          const renderW = run.width + bleed;
                          return (
                            <svg
                              key={run.key}
                              x={run.dstX}
                              y={run.yOffset}
                              width={renderW}
                              height={vb.height}
                              viewBox={`${run.srcX} 0 ${renderW} ${vb.height}`}
                              dangerouslySetInnerHTML={{
                                __html: pageInners.continuousBySource.get(run.sourceKey) ?? '',
                              }}
                            />
                          );
                        })}
                        {/* Header text conflicts (Title/Composer) sit above top staff on strip 0 */}
                        {textConflicts.map((conflict) => {
                          const activeVer = effectiveVersionFor(conflict);
                          if (activeVer === firstStripHeaderVer) return null;

                          const stripBox = headerMaps[firstStripHeaderVer].get(conflict.textStyle!);
                          const srcBox = headerMaps[activeVer].get(conflict.textStyle!);
                          if (!stripBox || !srcBox) return null;

                          const bandTop = Math.max(0, Math.min(stripBox.y, srcBox.y) - 100);
                          const bandBottom = Math.min(
                            topStaffTopY - 460,
                            Math.max(stripBox.y + stripBox.height, srcBox.y + srcBox.height) + 100
                          );
                          const bandHeight = Math.max(40, bandBottom - bandTop);
                          const bandX = Math.max(0, Math.min(stripBox.x, srcBox.x) - 180);
                          const bandRight = Math.min(
                            vb.width,
                            Math.max(stripBox.x + stripBox.width, srcBox.x + srcBox.width) + 380
                          );
                          const bandW = Math.max(100, bandRight - bandX);
                          const srcInner = pageInners.continuousBySource.get(activeVer) ?? '';

                          return (
                            <g key={`stitched-text-${conflict.id}`}>
                              <rect
                                x={bandX}
                                y={bandTop}
                                width={bandW}
                                height={bandHeight}
                                fill={ARCHIVAL_PAPER}
                              />
                              <svg
                                x={bandX}
                                y={bandTop}
                                width={bandW}
                                height={bandHeight}
                                viewBox={`${bandX} ${bandTop} ${bandW} ${bandHeight}`}
                                dangerouslySetInnerHTML={{ __html: srcInner }}
                              />
                            </g>
                          );
                        })}
                      </svg>
                    ) : (
                      <div
                        className={
                          isContinuous
                            ? 'h-full w-full select-none [&>svg]:h-full [&>svg]:w-full'
                            : 'score-svg-full select-none'
                        }
                        dangerouslySetInnerHTML={{
                          __html: tintedDisplayPages[pageIdx] ?? page.svg,
                        }}
                      />
                    )}

                    {/* Optimistic Patches (Page mode while awaiting exact re-engrave) + Clickable Overlays */}
                    <svg
                      viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      {/* 1. Optimistic 0ms Patched Header Texts (skipped in stitched or exact mode) */}
                      {!useStitched &&
                        !usingExactLayout &&
                        textConflicts.map((conflict) => {
                          const activeVer = effectiveVersionFor(conflict);
                          if (activeVer === 'base') return null;

                          const baseBox = headerMaps.base.get(conflict.textStyle!);
                          const srcBox = headerMaps[activeVer].get(conflict.textStyle!);
                          if (!baseBox || !srcBox || baseBox.page !== page.page) return null;

                          const bandTop = Math.min(baseBox.y, srcBox.y) - 110;
                          const bandBottom =
                            Math.max(baseBox.y + baseBox.height, srcBox.y + srcBox.height) + 110;
                          const bandHeight = bandBottom - bandTop;
                          const bandX = Math.max(vb.x, Math.min(baseBox.x, srcBox.x) - 200);
                          const bandRight = Math.min(
                            vb.x + vb.width,
                            Math.max(baseBox.x + baseBox.width, srcBox.x + srcBox.width) + 400
                          );
                          const bandW = Math.max(100, bandRight - bandX);
                          const srcInner =
                            activeVer === 'ours'
                              ? pageInners.oursText[srcBox.page] ?? ''
                              : pageInners.theirsText[srcBox.page] ?? '';

                          return (
                            <g key={`patch-text-${conflict.id}`}>
                              <rect
                                x={bandX}
                                y={bandTop}
                                width={bandW}
                                height={bandHeight}
                                fill={ARCHIVAL_PAPER}
                              />
                              <svg
                                x={bandX}
                                y={bandTop}
                                width={bandW}
                                height={bandHeight}
                                viewBox={`${bandX} ${bandTop} ${bandW} ${bandHeight}`}
                                dangerouslySetInnerHTML={{ __html: srcInner }}
                              />
                            </g>
                          );
                        })}

                      {/* 2. Optimistic 0ms Patched Measures (skipped in stitched or exact mode) */}
                      {!useStitched &&
                        !usingExactLayout &&
                        measureConflicts.map((conflict) => {
                          const activeVer = effectiveVersionFor(conflict);
                          if (activeVer === 'base') return null;

                          return getConflictMeasureRange(conflict).map((mIdx) => {
                            const dst = getSingleMeasureRect('base', mIdx, conflict.staffId!);
                            const src = getSingleMeasureRect(activeVer, mIdx, conflict.staffId!);
                            if (!dst || !src || dst.page !== page.page) return null;

                            const srcInner =
                              activeVer === 'ours'
                                ? pageInners.oursMeasures[src.page] ?? ''
                                : pageInners.theirsMeasures[src.page] ?? '';
                            const lineGap = (dst.staffBottom - dst.staffTop) / 4;
                            const staffLineYs = [0, 1, 2, 3, 4].map(
                              (i) => dst.staffTop + i * lineGap
                            );

                            return (
                              <g key={`patch-m-${conflict.id}-${mIdx}`}>
                                <rect
                                  x={dst.x + 12}
                                  y={dst.y}
                                  width={Math.max(0, dst.width - 24)}
                                  height={dst.height}
                                  fill={ARCHIVAL_PAPER}
                                />
                                {staffLineYs.map((ly, idx) => (
                                  <line
                                    key={idx}
                                    x1={dst.x}
                                    y1={ly}
                                    x2={dst.x + dst.width}
                                    y2={ly}
                                    stroke="#000000"
                                    strokeWidth={9.09}
                                  />
                                ))}
                                <svg
                                  x={dst.x + 14}
                                  y={dst.y}
                                  width={Math.max(0, dst.width - 28)}
                                  height={dst.height}
                                  viewBox={`${src.x + 14} ${src.y} ${Math.max(1, src.width - 28)} ${src.height}`}
                                  preserveAspectRatio="xMidYMid meet"
                                  dangerouslySetInnerHTML={{ __html: srcInner }}
                                />
                              </g>
                            );
                          });
                        })}

                      {/* 3. Clickable Header Text Highlight Boxes */}
                      {textConflicts.map((conflict) => {
                        const activeVer = effectiveVersionFor(conflict);
                        const box = usingExactLayout
                          ? activeHeaderMap.get(conflict.textStyle!)
                          : headerMaps[activeVer].get(conflict.textStyle!) ??
                            headerMaps.base.get(conflict.textStyle!);
                        if (!box || box.page !== page.page) return null;

                        const choice = resolutions[conflict.id];
                        const isSelected = conflict.id === selectedConflictId;
                        const labelName = (conflict.textStyle ?? 'text').toUpperCase();
                        const { fill, stroke, badgeBg, badgeText } = getBoxVisuals(
                          conflict,
                          choice,
                          labelName,
                          oursLabel,
                          theirsLabel
                        );

                        const padX = 160;
                        const padY = 85;
                        const rx = box.x - padX;
                        const ry = box.y - padY;
                        const rw = box.width + padX * 2;
                        const rh = box.height + padY * 2;
                        const pillWidth = Math.max(badgeText.length * 80 + 115, 1120);
                        const pillHeight = 186;
                        const pillX = rx + 20;
                        const pillY = Math.max(vb.y + 18, ry - pillHeight - 20);

                        return (
                          <g
                            key={conflict.id}
                            onClick={() => onSelectConflict(conflict.id)}
                            className="pointer-events-auto cursor-pointer transition-opacity hover:opacity-95"
                          >
                            <title>{conflict.description} — Click to review</title>
                            <rect
                              x={rx}
                              y={ry}
                              width={rw}
                              height={rh}
                              rx={70}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={isSelected ? 40 : 22}
                            />
                            <rect
                              x={pillX}
                              y={pillY}
                              width={pillWidth}
                              height={pillHeight}
                              rx={52}
                              fill={badgeBg}
                            />
                            <text
                              x={pillX + 54}
                              y={pillY + 128}
                              fill="#fafaf9"
                              fontSize={100}
                              fontWeight={700}
                              letterSpacing="2.5"
                              fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
                            >
                              {badgeText}
                            </text>
                          </g>
                        );
                      })}

                      {/* 4. Clickable Measure & Phrase Highlight Boxes */}
                      {measureConflicts.map((conflict) => {
                        const indices = getConflictMeasureRange(conflict);
                        const startNum = conflict.measureNumber ?? 1;
                        const endNum = conflict.endMeasureNumber ?? startNum;
                        const rangeTag =
                          endNum > startNum ? `mm. ${startNum}–${endNum}` : `m.${startNum}`;

                        const choice = resolutions[conflict.id];
                        const isSelected = conflict.id === selectedConflictId;
                        const { fill, stroke, badgeBg, badgeText } = getBoxVisuals(
                          conflict,
                          choice,
                          rangeTag,
                          oursLabel,
                          theirsLabel
                        );

                        const rectsOnPage = indices
                          .map((mIdx) => getDisplayMeasureRect(mIdx, conflict.staffId!))
                          .filter((r): r is NonNullable<typeof r> =>
                            Boolean(r && r.page === page.page)
                          );

                        if (rectsOnPage.length === 0) return null;

                        const rowGroups: Array<typeof rectsOnPage> = [];
                        for (const r of rectsOnPage) {
                          const last = rowGroups[rowGroups.length - 1];
                          if (last && Math.abs(last[0].systemY - r.systemY) < 120) {
                            last.push(r);
                          } else {
                            rowGroups.push([r]);
                          }
                        }

                        const firstGlobalRect = getDisplayMeasureRect(
                          indices[0],
                          conflict.staffId!
                        );

                        return rowGroups.map((row, rowIdx) => {
                          const padX = 28;
                          const rx = Math.min(...row.map((r) => r.x)) - padX;
                          const rightX = Math.max(...row.map((r) => r.x + r.width)) + padX;
                          const rw = rightX - rx;
                          const ry = row[0].y;
                          const rh = row[0].height;

                          const isPhraseStartRow =
                            firstGlobalRect &&
                            firstGlobalRect.page === page.page &&
                            Math.abs(firstGlobalRect.systemY - row[0].systemY) < 120 &&
                            rowIdx === 0;

                          const pillWidth = Math.max(badgeText.length * 74 + 105, 1020);
                          const pillHeight = 180;
                          const pillX = rx + 24;
                          const pillY = Math.max(vb.y + 24, ry - pillHeight - 14);

                          return (
                            <g
                              key={`${conflict.id}-row-${rowIdx}`}
                              onClick={() => onSelectConflict(conflict.id)}
                              className="pointer-events-auto cursor-pointer transition-opacity hover:opacity-95"
                            >
                              <title>{conflict.description} — Click to review</title>
                              <rect
                                x={rx}
                                y={ry}
                                width={rw}
                                height={rh}
                                rx={70}
                                fill={fill}
                                stroke={stroke}
                                strokeWidth={isSelected ? 40 : 22}
                              />
                              {isPhraseStartRow && (
                                <>
                                  <rect
                                    x={pillX}
                                    y={pillY}
                                    width={pillWidth}
                                    height={pillHeight}
                                    rx={52}
                                    fill={badgeBg}
                                  />
                                  <text
                                    x={pillX + 54}
                                    y={pillY + 124}
                                    fill="#fafaf9"
                                    fontSize={98}
                                    fontWeight={700}
                                    letterSpacing="2.5"
                                    fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
                                  >
                                    {badgeText}
                                  </text>
                                </>
                              )}
                            </g>
                          );
                        });
                      })}
                    </svg>
                  </div>
                );
              })}
            </div>
          );
        })()
      )}
    </div>
  );
}
