import { useMemo } from 'react';
import { Music2 } from 'lucide-react';
import type { RenderedScoreLayout } from '../types.ts';

/**
 * Strips the outer <svg ...>...</svg> wrapper and optional full-page white background path
 * so MuseScore vector primitives can be composited cleanly inside any nested <svg viewBox="...">.
 */
export function extractSvgInnerMarkup(svg: string, stripBackground = true): string {
  const openEnd = svg.indexOf('>', svg.indexOf('<svg'));
  const closeStart = svg.lastIndexOf('</svg>');
  if (openEnd === -1 || closeStart === -1) return '';
  let inner = svg.slice(openEnd + 1, closeStart);
  if (stripBackground) {
    // Strip the opaque full-page white background <path fill="#ffffff" .../>
    inner = inner.replace(/<path[^>]*fill="#ffffff"[^>]*\/>/i, '');
  }
  return inner;
}

interface MeasureCropSvgProps {
  layout: RenderedScoreLayout | null;
  staffIndex: number;
  measureIndex: number;
}

/**
 * Renders a razor-sharp single-measure sheet music snippet in 0ms directly from the
 * already-loaded full-score MuseScore SVG via viewBox cropping (zero network requests).
 */
export function MeasureCropSvg({
  layout,
  staffIndex,
  measureIndex,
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
      inner: extractSvgInnerMarkup(page.svg, false),
    };
  }, [layout, staffIndex, measureIndex]);

  if (!crop) {
    return (
      <div className="flex min-h-[90px] items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-slate-900/60 p-4 text-xs text-slate-400">
        <Music2 className="h-4 w-4" />
        <span>Loading engraving...</span>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-stone-200 bg-[#fdfcf7] px-3 py-2 shadow-inner">
      <svg
        viewBox={crop.viewBox}
        className="block h-auto max-h-[150px] w-full"
        preserveAspectRatio="xMidYMid meet"
        dangerouslySetInnerHTML={{ __html: crop.inner }}
      />
    </div>
  );
}
