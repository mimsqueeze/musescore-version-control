import { useEffect, useState } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import type {
  ConflictChoice,
  MergeConflict,
  RenderedScoreLayout,
  StaffInfo,
} from '../types.ts';

interface InteractiveScoreCanvasProps {
  staves: StaffInfo[];
  conflicts: MergeConflict[];
  resolutions: Record<string, ConflictChoice>;
  layoutRevision: number;
  selectedConflictId: string | null;
  previewChoice: ConflictChoice | null;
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
  let fill = 'rgba(245, 158, 11, 0.18)';
  let stroke = '#d97706';
  let badgeBg = '#b45309';
  let badgeText = `3-WAY · ${targetLabel}`;

  if (!choice) {
    if (conflict.changeType === 'ours-only') {
      fill = 'rgba(99, 102, 241, 0.16)';
      stroke = '#6366f1';
      badgeBg = '#4f46e5';
      badgeText = `REVIEW OURS · ${targetLabel}`;
    } else if (conflict.changeType === 'theirs-only') {
      fill = 'rgba(20, 184, 166, 0.16)';
      stroke = '#0d9488';
      badgeBg = '#0f766e';
      badgeText = `REVIEW THEIRS · ${targetLabel}`;
    } else if (conflict.changeType === 'both-identical') {
      fill = 'rgba(168, 85, 247, 0.15)';
      stroke = '#9333ea';
      badgeBg = '#7e22ce';
      badgeText = `REVIEW · ${targetLabel}`;
    }
  } else if (choice === 'ours') {
    fill = 'rgba(99, 102, 241, 0.11)';
    stroke = '#4f46e5';
    badgeBg = '#4338ca';
    badgeText = `✓ OURS · ${targetLabel}`;
  } else if (choice === 'theirs') {
    fill = 'rgba(16, 185, 129, 0.13)';
    stroke = '#059669';
    badgeBg = '#047857';
    badgeText = `✓ THEIRS · ${targetLabel}`;
  } else if (choice === 'base') {
    fill = 'rgba(100, 116, 139, 0.13)';
    stroke = '#475569';
    badgeBg = '#334155';
    badgeText = `✓ BASE · ${targetLabel}`;
  }

  if (isSelected && previewChoice) {
    badgeText = `PREVIEW ${previewChoice.toUpperCase()} · ${targetLabel}`;
  }

  return { fill, stroke, badgeBg, badgeText };
}

export function InteractiveScoreCanvas({
  staves,
  conflicts,
  resolutions,
  layoutRevision,
  selectedConflictId,
  previewChoice,
  museScoreAvailable,
  onSelectConflict,
}: InteractiveScoreCanvasProps) {
  const [layout, setLayout] = useState<RenderedScoreLayout | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePreviewKey =
    selectedConflictId && previewChoice ? `${selectedConflictId}:${previewChoice}` : '';

  useEffect(() => {
    if (!museScoreAvailable) return;

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ version: 'merged' });
    if (selectedConflictId && previewChoice) {
      params.set('previewConflictId', selectedConflictId);
      params.set('previewChoice', previewChoice);
    }
    params.set('rev', String(layoutRevision));

    fetch(`/api/layout?${params.toString()}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Layout render failed (${res.status})`);
        }
        return (await res.json()) as RenderedScoreLayout;
      })
      .then((data) => {
        setLayout(data);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to render full score');
        setLoading(false);
      });

    return () => controller.abort();
  }, [museScoreAvailable, layoutRevision, activePreviewKey]);

  if (!museScoreAvailable) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-900/60 p-10 text-sm text-slate-400">
        <Music2 className="h-5 w-5" />
        <span>Install MuseScore Studio 4 to enable full-score interactive overlays.</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-6 text-sm text-rose-200">
        {error}
      </div>
    );
  }

  if (!layout) {
    return (
      <div className="flex min-h-[360px] items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#fdfcf7] text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="text-sm font-medium">
          Engraving full score & mapping measure coordinates via MuseScore Studio 4...
        </span>
      </div>
    );
  }

  const staffIndexById = new Map(staves.map((s, idx) => [s.id, idx]));
  const measureByIndex = new Map(layout.measures.map((m) => [m.measureIndex, m]));
  const headerTextByStyle = new Map(
    (layout.headerTexts ?? []).map((h) => [h.style, h])
  );

  const measureConflicts = conflicts.filter(
    (c) => c.kind === 'measure' && c.measureIndex !== undefined && c.staffId !== undefined
  );
  const textConflicts = conflicts.filter(
    (c) => c.kind === 'text' && c.textStyle !== undefined
  );

  function computeRect(measureIndex: number, staffId: string) {
    const mBox = measureByIndex.get(measureIndex);
    if (!mBox) return null;
    const sIdx = staffIndexById.get(staffId) ?? 0;
    const band = mBox.staffBands[sIdx] ?? mBox.staffBands[0];
    const padX = 35;
    const padY = 170;
    return {
      page: mBox.page,
      x: mBox.x - padX,
      y: band.top - padY,
      width: mBox.width + padX * 2,
      height: band.bottom - band.top + padY * 2,
    };
  }

  return (
    <div className="relative space-y-6">
      {loading && (
        <div className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full border border-indigo-500/40 bg-slate-900/95 px-4 py-2 text-xs font-medium text-indigo-200 shadow-xl backdrop-blur">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Updating live engraving...
        </div>
      )}

      {layout.pages.map((page) => {
        const vb = page.viewBox;
        return (
          <div
            key={page.page}
            className="relative overflow-hidden rounded-xl border border-stone-300 bg-[#fdfcf7] shadow-2xl"
          >
            {/* Base MuseScore Engraved SVG */}
            <div
              className="score-svg-full select-none"
              dangerouslySetInnerHTML={{ __html: page.svg }}
            />

            {/* Exact ViewBox Interactive Highlight Layer */}
            <svg
              viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
              preserveAspectRatio="xMidYMid meet"
            >
              {/* Clickable Header Text Review Overlays (Title / Subtitle / Composer / Lyricist) */}
              {textConflicts.map((conflict) => {
                const box = headerTextByStyle.get(conflict.textStyle!);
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
                const pillWidth = Math.max(rw * 0.52, 1450);
                const pillHeight = 230;
                const pillX = rx + 25;
                const pillY = Math.max(vb.y + 20, ry - pillHeight - 25);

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
                      rx={75}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSelected ? 48 : 28}
                    />
                    <rect
                      x={pillX}
                      y={pillY}
                      width={pillWidth}
                      height={pillHeight}
                      rx={60}
                      fill={badgeBg}
                    />
                    <text
                      x={pillX + 65}
                      y={pillY + 155}
                      fill="#ffffff"
                      fontSize={120}
                      fontWeight={700}
                      fontFamily="system-ui, -apple-system, sans-serif"
                    >
                      {badgeText}
                    </text>
                  </g>
                );
              })}

              {/* Clickable Measure Review Overlays */}
              {measureConflicts.map((conflict) => {
                const rect = computeRect(conflict.measureIndex!, conflict.staffId!);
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

                const pillWidth = Math.max(rect.width * 0.78, 1380);
                const pillHeight = 225;
                const pillX = rect.x + 25;
                const pillY = Math.max(vb.y + 20, rect.y - pillHeight - 25);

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
                      rx={75}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSelected ? 48 : 28}
                    />
                    <rect
                      x={pillX}
                      y={pillY}
                      width={pillWidth}
                      height={pillHeight}
                      rx={60}
                      fill={badgeBg}
                    />
                    <text
                      x={pillX + 60}
                      y={pillY + 150}
                      fill="#ffffff"
                      fontSize={118}
                      fontWeight={700}
                      fontFamily="system-ui, -apple-system, sans-serif"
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
