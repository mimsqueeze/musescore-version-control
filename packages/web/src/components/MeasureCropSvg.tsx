import { useMemo } from 'react';
import { Music2 } from 'lucide-react';
import type { MeasureBox, RenderedScoreLayout } from '../types.ts';

/**
 * Strips the outer <svg ...>...</svg> wrapper and optional full-page white background path
 * so MuseScore vector primitives render transparently over custom paper tints (e.g. #f8f4e8).
 */
export function extractSvgInnerMarkup(
  svg: string,
  stripBackground = true,
  stripBarLines = false
): string {
  const openEnd = svg.indexOf('>', svg.indexOf('<svg'));
  const closeStart = svg.lastIndexOf('</svg>');
  if (openEnd === -1 || closeStart === -1) return '';
  let inner = svg.slice(openEnd + 1, closeStart);
  if (stripBackground) {
    inner = inner.replace(/<path[^>]*fill="#ffffff"[^>]*\/>/i, '');
  }
  if (stripBarLines) {
    // Strip source barlines during 0ms optimistic patching so Base's single aligned barlines never double up
    inner = inner.replace(/<polyline[^>]*class="BarLine"[^>]*\/>/gi, '');
  }
  return inner;
}

/**
 * Replaces MuseScore 4's opaque white page backdrop inside a full SVG string
 * with a custom archival paper tint (e.g. #f8f4e8 from musescore-template).
 */
export function tintMuseScoreSvg(svg: string, paperColor: string): string {
  return svg.replace(/(<path[^>]*fill=")#ffffff("[^>]*\/>)/i, `$1${paperColor}$2`);
}

interface MeasureCropSvgProps {
  layout: RenderedScoreLayout | null;
  staffIndex: number;
  startMeasureIndex: number;
  endMeasureIndex?: number;
  paperColor?: string;
}

interface RowSlice {
  key: string;
  viewBox: string;
  inner: string;
}

/**
 * Renders a single measure OR a multi-measure musical phrase (stacked cleanly by system row)
 * in 0ms directly from the already-loaded full-score MuseScore SVG via viewBox cropping.
 */
export function MeasureCropSvg({
  layout,
  staffIndex,
  startMeasureIndex,
  endMeasureIndex,
  paperColor = '#f8f4e8',
}: MeasureCropSvgProps) {
  const endIdx = endMeasureIndex ?? startMeasureIndex;

  const rows: RowSlice[] = useMemo(() => {
    if (!layout) return [];

    const selected: MeasureBox[] = [];
    for (let m = startMeasureIndex; m <= endIdx; m++) {
      const box = layout.measures.find((item) => item.measureIndex === m);
      if (box) selected.push(box);
    }
    if (selected.length === 0) return [];

    // Group contiguous measures on the same page & system row, wrapping long continuous rows at 4 bars
    const systemGroups: MeasureBox[][] = [];
    for (const box of selected) {
      const prev = systemGroups[systemGroups.length - 1];
      if (
        prev &&
        prev.length < 4 &&
        prev[0].page === box.page &&
        Math.abs(prev[0].y - box.y) < 120
      ) {
        prev.push(box);
      } else {
        systemGroups.push([box]);
      }
    }

    const pageInnerCache = new Map<number, string>();
    const result: RowSlice[] = [];

    for (const group of systemGroups) {
      const pageNum = group[0].page;
      const page = layout.pages.find((p) => p.page === pageNum);
      if (!page) continue;

      let inner = pageInnerCache.get(pageNum);
      if (inner === undefined) {
        inner = extractSvgInnerMarkup(page.svg, true);
        pageInnerCache.set(pageNum, inner);
      }

      const bands = group[0].staffBands;
      const band = bands[staffIndex] ?? bands[0];
      const prevBand = staffIndex > 0 ? bands[staffIndex - 1] : undefined;
      const nextBand = staffIndex < bands.length - 1 ? bands[staffIndex + 1] : undefined;

      const gapAbove = prevBand ? band.top - prevBand.bottom : 9999;
      const gapBelow = nextBand ? nextBand.top - band.bottom : 9999;

      // Generous asymmetric margins so Tempo, RehearsalMarks, StaffText (pizz./dolce/espressivo),
      // slurs, fermatas, and Dynamics (mp, mf, f, ff) never clip
      const padX = group.length > 1 ? 85 : 110;
      const padTop = Math.min(460, Math.round(gapAbove * 0.48));
      const padBottom = Math.min(480, Math.round(gapBelow * 0.51));

      const minX = Math.min(...group.map((g) => g.x));
      const maxX = Math.max(...group.map((g) => g.x + g.width));

      const vx = Math.max(page.viewBox.x, minX - padX);
      const vy = Math.max(page.viewBox.y, band.top - padTop);
      const vw = maxX - minX + padX * 2;
      const vh = band.bottom - band.top + padTop + padBottom;

      result.push({
        key: `${pageNum}-${group[0].measureIndex}-${group[group.length - 1].measureIndex}`,
        viewBox: `${vx} ${vy} ${vw} ${vh}`,
        inner,
      });
    }

    return result;
  }, [layout, staffIndex, startMeasureIndex, endIdx]);

  if (rows.length === 0) {
    return (
      <div
        className="flex min-h-[78px] items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 p-4 text-xs text-stone-500"
        style={{ backgroundColor: paperColor }}
      >
        <Music2 className="h-4 w-4" />
        <span>Loading engraving...</span>
      </div>
    );
  }

  return (
    <div
      className="space-y-1.5 overflow-hidden rounded-lg border border-stone-300/80 px-2.5 py-2 shadow-[inset_0_1px_2px_rgba(28,25,23,0.05)]"
      style={{ backgroundColor: paperColor }}
    >
      {rows.map((row) => (
        <svg
          key={row.key}
          viewBox={row.viewBox}
          className="block h-auto max-h-[175px] w-full"
          preserveAspectRatio="xMidYMid meet"
          dangerouslySetInnerHTML={{ __html: row.inner }}
        />
      ))}
    </div>
  );
}
