import { useMemo } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import { extractSvgInnerMarkup, tintMuseScoreSvg } from './MeasureCropSvg.tsx';
import type {
  ConflictChoice,
  HeaderTextBox,
  LayoutsBundle,
  MeasureBox,
  MergeConflict,
  StaffInfo,
} from '../types.ts';

interface InteractiveScoreCanvasProps {
  bundle: LayoutsBundle | null;
  bundleError: string | null;
  staves: StaffInfo[];
  conflicts: MergeConflict[];
  resolutions: Record<string, ConflictChoice>;
  selectedConflictId: string | null;
  previewChoice: ConflictChoice | null;
  paperColor: string;
  museScoreAvailable: boolean;
  onSelectConflict: (conflictId: string) => void;
}

function getBoxVisuals(
  conflict: MergeConflict,
  choice: ConflictChoice | undefined,
  isSelected: boolean,
  previewChoice: ConflictChoice | null,
  targetLabel: string
) {
  let fill = 'rgba(217, 119, 6, 0.13)';
  let stroke = '#b45309';
  let badgeBg = '#92400e';
  let badgeText = `3-WAY · ${targetLabel}`;

  if (!choice) {
    if (conflict.changeType === 'ours-only') {
      fill = 'rgba(79, 70, 229, 0.10)';
      stroke = '#4338ca';
      badgeBg = '#3730a3';
      badgeText = `OURS · ${targetLabel}`;
    } else if (conflict.changeType === 'theirs-only') {
      fill = 'rgba(13, 148, 136, 0.11)';
      stroke = '#0f766e';
      badgeBg = '#115e59';
      badgeText = `THEIRS · ${targetLabel}`;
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
    badgeText = `✓ OURS · ${targetLabel}`;
  } else if (choice === 'theirs') {
    fill = 'rgba(13, 148, 136, 0.07)';
    stroke = '#0f766e';
    badgeBg = '#115e59';
    badgeText = `✓ THEIRS · ${targetLabel}`;
  } else if (choice === 'base') {
    fill = 'rgba(120, 113, 108, 0.07)';
    stroke = '#57534e';
    badgeBg = '#44403c';
    badgeText = `✓ BASE · ${targetLabel}`;
  }

  if (isSelected && previewChoice) {
    badgeText = `PREVIEW ${previewChoice.toUpperCase()} · ${targetLabel}`;
  }

  return { fill, stroke, badgeBg, badgeText };
}

/**
 * Renders the full engraved Base score on warm archival paper (#f8f4e8) and composites
 * accepted/previewed measure & title patches directly from pre-rendered Ours/Theirs SVGs in 0ms.
 */
export function InteractiveScoreCanvas({
  bundle,
  bundleError,
  staves,
  conflicts,
  resolutions,
  selectedConflictId,
  previewChoice,
  paperColor,
  museScoreAvailable,
  onSelectConflict,
}: InteractiveScoreCanvasProps) {
  const pageInners = useMemo(() => {
    if (!bundle) return null;
    return {
      base: bundle.base.pages.map((p) => extractSvgInnerMarkup(p.svg, true)),
      ours: bundle.ours.pages.map((p) => extractSvgInnerMarkup(p.svg, true)),
      theirs: bundle.theirs.pages.map((p) => extractSvgInnerMarkup(p.svg, true)),
    };
  }, [bundle]);

  const tintedBasePages = useMemo(() => {
    if (!bundle) return [];
    return bundle.base.pages.map((p) => tintMuseScoreSvg(p.svg, paperColor));
  }, [bundle, paperColor]);

  if (!museScoreAvailable) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 bg-[#f8f4e8] p-10 text-sm text-stone-600">
        <Music2 className="h-5 w-5" />
        <span>Install MuseScore Studio 4 to enable full-score interactive overlays.</span>
      </div>
    );
  }

  if (bundleError) {
    return (
      <div className="rounded-xl border border-rose-300 bg-rose-50 p-6 text-sm text-rose-800">
        {bundleError}
      </div>
    );
  }

  if (!bundle || !pageInners) {
    return (
      <div
        className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-xl border border-stone-300/80 p-8 text-stone-600 shadow-sm"
        style={{ backgroundColor: paperColor }}
      >
        <Loader2 className="h-6 w-6 animate-spin text-stone-700" />
        <span className="font-serif text-base font-medium text-stone-800">
          Engraving Base, Ours &amp; Theirs with MuseScore Studio 4...
        </span>
        <span className="text-xs text-stone-500">
          One-time warmup — after this, every preview, accept, and reset renders in 0ms.
        </span>
      </div>
    );
  }

  const staffIndexById = new Map(staves.map((s, idx) => [s.id, idx]));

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
    (c) => c.kind === 'measure' && c.measureIndex !== undefined && c.staffId !== undefined
  );
  const textConflicts = conflicts.filter(
    (c) => c.kind === 'text' && c.textStyle !== undefined
  );

  function getMeasureRect(version: ConflictChoice, measureIndex: number, staffId: string) {
    const mBox = measureMaps[version].get(measureIndex);
    if (!mBox) return null;
    const sIdx = staffIndexById.get(staffId) ?? 0;
    const band = mBox.staffBands[sIdx] ?? mBox.staffBands[0];
    const padX = 28;
    const padY = 175;
    return {
      page: mBox.page,
      x: mBox.x - padX,
      y: band.top - padY,
      width: mBox.width + padX * 2,
      height: band.bottom - band.top + padY * 2,
      staffTop: band.top,
      staffBottom: band.bottom,
      rawX: mBox.x,
      rawWidth: mBox.width,
    };
  }

  function effectiveVersionFor(conflict: MergeConflict): ConflictChoice {
    if (conflict.id === selectedConflictId && previewChoice) return previewChoice;
    return resolutions[conflict.id] ?? 'base';
  }

  return (
    <div className="relative space-y-6">
      {bundle.base.pages.map((page, pageIdx) => {
        const vb = page.viewBox;
        return (
          <div
            key={page.page}
            className="relative overflow-hidden rounded-xl border border-stone-300/90 shadow-[0_12px_36px_-12px_rgba(41,37,36,0.18),0_2px_6px_rgba(41,37,36,0.06)]"
            style={{ backgroundColor: paperColor }}
          >
            {/* Tinted Base MuseScore Engraved SVG */}
            <div
              className="score-svg-full select-none"
              dangerouslySetInnerHTML={{ __html: tintedBasePages[pageIdx] ?? page.svg }}
            />

            {/* 0ms Instant Composited Patches + Clickable Highlight Overlays */}
            <svg
              viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
              preserveAspectRatio="xMidYMid meet"
            >
              {/* 1. Composite patched header texts (Title / Composer / etc.) on matching paperColor */}
              {textConflicts.map((conflict) => {
                const activeVer = effectiveVersionFor(conflict);
                if (activeVer === 'base') return null;

                const baseBox = headerMaps.base.get(conflict.textStyle!);
                const srcBox = headerMaps[activeVer].get(conflict.textStyle!);
                if (!baseBox || !srcBox || baseBox.page !== page.page) return null;

                const bandTop = Math.min(baseBox.y, srcBox.y) - 110;
                const bandBottom =
                  Math.max(baseBox.y + baseBox.height, srcBox.y + srcBox.height) + 110;
                const bandHeight = bandBottom - bandTop;
                const bandX = vb.x + 250;
                const bandW = vb.width - 500;
                const srcInner = pageInners[activeVer][srcBox.page] ?? '';

                return (
                  <g key={`patch-text-${conflict.id}`}>
                    <rect
                      x={bandX}
                      y={bandTop}
                      width={bandW}
                      height={bandHeight}
                      fill={paperColor}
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

              {/* 2. Composite patched measures on matching paperColor */}
              {measureConflicts.map((conflict) => {
                const activeVer = effectiveVersionFor(conflict);
                if (activeVer === 'base') return null;

                const dst = getMeasureRect('base', conflict.measureIndex!, conflict.staffId!);
                const src = getMeasureRect(activeVer, conflict.measureIndex!, conflict.staffId!);
                if (!dst || !src || dst.page !== page.page) return null;

                const srcInner = pageInners[activeVer][src.page] ?? '';
                const lineGap = (dst.staffBottom - dst.staffTop) / 4;
                const staffLineYs = [0, 1, 2, 3, 4].map((i) => dst.staffTop + i * lineGap);

                return (
                  <g key={`patch-m-${conflict.id}`}>
                    <rect
                      x={dst.rawX + 10}
                      y={dst.y}
                      width={Math.max(0, dst.rawWidth - 20)}
                      height={dst.height}
                      fill={paperColor}
                    />
                    {staffLineYs.map((ly, idx) => (
                      <line
                        key={idx}
                        x1={dst.rawX}
                        y1={ly}
                        x2={dst.rawX + dst.rawWidth}
                        y2={ly}
                        stroke="#000000"
                        strokeWidth={9.09}
                      />
                    ))}
                    <svg
                      x={dst.rawX + 12}
                      y={dst.y}
                      width={Math.max(0, dst.rawWidth - 24)}
                      height={dst.height}
                      viewBox={`${src.rawX + 8} ${src.y} ${Math.max(1, src.rawWidth - 16)} ${src.height}`}
                      preserveAspectRatio="xMidYMid meet"
                      dangerouslySetInnerHTML={{ __html: srcInner }}
                    />
                  </g>
                );
              })}

              {/* 3. Clickable Header Text Highlight Boxes */}
              {textConflicts.map((conflict) => {
                const activeVer = effectiveVersionFor(conflict);
                const box =
                  headerMaps[activeVer].get(conflict.textStyle!) ??
                  headerMaps.base.get(conflict.textStyle!);
                if (!box || box.page !== page.page) return null;

                const choice = resolutions[conflict.id];
                const isSelected = conflict.id === selectedConflictId;
                const labelName = (conflict.textStyle ?? 'text').toUpperCase();
                const { fill, stroke, badgeBg, badgeText } = getBoxVisuals(
                  conflict,
                  choice,
                  isSelected,
                  previewChoice,
                  labelName
                );

                const padX = 180;
                const padY = 95;
                const rx = box.x - padX;
                const ry = box.y - padY;
                const rw = box.width + padX * 2;
                const rh = box.height + padY * 2;
                const pillWidth = Math.max(badgeText.length * 82 + 120, 1180);
                const pillHeight = 205;
                const pillX = rx + 20;
                const pillY = Math.max(vb.y + 20, ry - pillHeight - 24);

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
                      rx={56}
                      fill={badgeBg}
                    />
                    <text
                      x={pillX + 60}
                      y={pillY + 138}
                      fill="#fafaf9"
                      fontSize={108}
                      fontWeight={700}
                      letterSpacing="3"
                      fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
                    >
                      {badgeText}
                    </text>
                  </g>
                );
              })}

              {/* 4. Clickable Measure Highlight Boxes */}
              {measureConflicts.map((conflict) => {
                const rect = getMeasureRect('base', conflict.measureIndex!, conflict.staffId!);
                if (!rect || rect.page !== page.page) return null;

                const choice = resolutions[conflict.id];
                const isSelected = conflict.id === selectedConflictId;
                const { fill, stroke, badgeBg, badgeText } = getBoxVisuals(
                  conflict,
                  choice,
                  isSelected,
                  previewChoice,
                  `m.${conflict.measureNumber}`
                );

                const pillWidth = Math.max(badgeText.length * 78 + 115, 1080);
                const pillHeight = 200;
                const pillX = rect.x + 20;
                const pillY = Math.max(vb.y + 20, rect.y - pillHeight - 22);

                return (
                  <g
                    key={conflict.id}
                    onClick={() => onSelectConflict(conflict.id)}
                    className="pointer-events-auto cursor-pointer transition-opacity hover:opacity-95"
                  >
                    <title>{conflict.description} — Click to review</title>
                    <rect
                      x={rect.x}
                      y={rect.y}
                      width={rect.width}
                      height={rect.height}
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
                      rx={56}
                      fill={badgeBg}
                    />
                    <text
                      x={pillX + 58}
                      y={pillY + 135}
                      fill="#fafaf9"
                      fontSize={105}
                      fontWeight={700}
                      letterSpacing="3"
                      fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
                    >
                      {badgeText}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        );
      })}
    </div>
  );
}
