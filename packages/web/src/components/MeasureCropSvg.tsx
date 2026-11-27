import { useMemo } from 'react';
import { Music2 } from 'lucide-react';
import type { RenderedScoreLayout } from '../types.ts';

/**
 * Strips the outer <svg ...>...</svg> wrapper and optional full-page white background path
 * so MuseScore vector primitives render transparently over custom paper tints (e.g. #f8f4e8).
 */
export function extractSvgInnerMarkup(svg: string, stripBackground = true): string {
  const openEnd = svg.indexOf('>', svg.indexOf('<svg'));
  const closeStart = svg.lastIndexOf('</svg>');
  if (openEnd === -1 || closeStart === -1) return '';
  let inner = svg.slice(openEnd + 1, closeStart);
  if (stripBackground) {
    // Strip MuseScore 4's hardcoded white full-page backdrop path
    inner = inner.replace(/<path[^>]*fill="#ffffff"[^>]*\/>/i, '');
  }
  return inner;
}

/**
 * Replaces MuseScore 4's opaque white page backdrop inside a full SVG string
 * with a custom archival paper tint (e.g. #f8f4e8 from musescore-template).
 */
export function tintMuseScoreSvg(svg: string, paperColor: string): string {
  return svg.replace(
    /(<path[^>]*fill=")#ffffff("[^>]*\/>)/i,
    `$1${paperColor}$2`
  );
}

interface MeasureCropSvgProps {
  layout: RenderedScoreLayout | null;
  staffIndex: number;
  measureIndex: number;
  paperColor?: string;
}

/**
 * Renders a razor-sharp single-measure sheet music snippet in 0ms directly from the
 * already-loaded full-score MuseScore SVG via viewBox cropping on warm paper.
 */
export function MeasureCropSvg({
  layout,
  staffIndex,
  measureIndex,
  paperColor = '#f8f4e8',
}: MeasureCropSvgProps) {
  const crop = useMemo(() => {
    if (!layout) return null;
    const mBox = layout.measures.find((m) => m.measureIndex === measureIndex);
    if (!mBox) return null;
    const page = layout.pages.find((p) => p.page === mBox.page);
    if (!page) return null;
    const band = mBox.staffBands[staffIndex] ?? mBox.staffBands[0];

    const padX = 110;
    const padY = 230;
    const vx = Math.max(page.viewBox.x, mBox.x - padX);
    const vy = Math.max(page.viewBox.y, band.top - padY);
    const vw = mBox.width + padX * 2;
    const vh = band.bottom - band.top + padY * 2;

    return {
      viewBox: `${vx} ${vy} ${vw} ${vh}`,
      inner: extractSvgInnerMarkup(page.svg, true),
    };
  }, [layout, staffIndex, measureIndex]);

  if (!crop) {
    return (
      <div
        className="flex min-h-[86px] items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 p-4 text-xs text-stone-500"
        style={{ backgroundColor: paperColor }}
      >
        <Music2 className="h-4 w-4" />
        <span>Loading engraving...</span>
      </div>
    );
  }

  return (
    <div
      className="overflow-hidden rounded-lg border border-stone-300/80 px-3 py-2 shadow-[inset_0_1px_2px_rgba(28,25,23,0.05)]"
      style={{ backgroundColor: paperColor }}
    >
      <svg
        viewBox={crop.viewBox}
        className="block h-auto max-h-[148px] w-full"
        preserveAspectRatio="xMidYMid meet"
        dangerouslySetInnerHTML={{ __html: crop.inner }}
      />
    </div>
  );
}
