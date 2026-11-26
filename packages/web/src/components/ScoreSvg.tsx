import { useEffect, useState } from 'react';
import { Loader2, Music2 } from 'lucide-react';

interface ScoreSvgProps {
  version: 'base' | 'ours' | 'theirs' | 'merged';
  staffId?: string;
  measureIndex?: number;
  context?: number;
  refreshKey?: string | number;
  fullPage?: boolean;
  museScoreAvailable: boolean;
}

export function ScoreSvg({
  version,
  staffId,
  measureIndex,
  context = 0,
  refreshKey = 0,
  fullPage = false,
  museScoreAvailable,
}: ScoreSvgProps) {
  const [svg, setSvg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!museScoreAvailable) return;

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ version });
    if (staffId) params.set('staffId', staffId);
    if (measureIndex !== undefined) {
      params.set('measure', String(measureIndex));
      params.set('context', String(context));
    }
    params.set('k', String(refreshKey));

    fetch(`/api/render?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Render failed (${res.status})`);
        }
        return res.text();
      })
      .then((markup) => {
        setSvg(markup);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to render notation');
        setLoading(false);
      });

    return () => controller.abort();
  }, [version, staffId, measureIndex, context, refreshKey, museScoreAvailable]);

  if (!museScoreAvailable) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-slate-900/60 p-6 text-xs text-slate-400">
        <Music2 className="h-4 w-4 shrink-0" />
        <span>MuseScore 4 CLI not detected — showing semantic note summary below.</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[120px] items-center justify-center gap-2 rounded-lg bg-[#fdfcf7] p-6 text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-xs font-medium">Engraving with MuseScore Studio...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-4 text-xs text-rose-300">
        Render error: {error}
      </div>
    );
  }

  return (
    <div
      className={`${
        fullPage ? 'score-svg-full' : 'score-svg-container'
      } overflow-x-auto rounded-lg border border-stone-200 bg-[#fdfcf7] p-4 shadow-inner`}
      dangerouslySetInnerHTML={{ __html: svg ?? '' }}
    />
  );
}
