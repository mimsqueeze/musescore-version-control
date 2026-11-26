import {
  extractMetadata,
  extractStaffInfos,
  getChildElements,
  getScoreStaves,
  parseMscx,
  summarizeMeasure,
} from './xml.js';
import type { MeasureDiffItem, MetadataChange, ScoreDiffResult } from './types.js';

/**
 * Computes a semantic musical diff between two .mscx score versions.
 */
export function diffScores(baseMscx: string, targetMscx: string): ScoreDiffResult {
  const baseDoc = parseMscx(baseMscx);
  const targetDoc = parseMscx(targetMscx);

  const staves = extractStaffInfos(targetDoc);
  const staffMap = new Map(staves.map((s) => [s.id, s]));

  // Metadata diff
  const baseMeta = extractMetadata(baseDoc);
  const targetMeta = extractMetadata(targetDoc);
  const metaKeys = new Set([...Object.keys(baseMeta), ...Object.keys(targetMeta)]);
  const metadataChanges: MetadataChange[] = [];

  for (const key of Array.from(metaKeys).sort()) {
    const b = baseMeta[key] ?? '';
    const t = targetMeta[key] ?? '';
    if (b !== t) {
      metadataChanges.push({ key, base: b, target: t });
    }
  }

  // Measure diff per staff
  const baseStaves = new Map(
    getScoreStaves(baseDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );
  const targetStaves = new Map(
    getScoreStaves(targetDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );

  const measureChanges: MeasureDiffItem[] = [];
  let totalMeasuresBase = 0;
  let totalMeasuresTarget = 0;

  const allStaffIds = new Set([...baseStaves.keys(), ...targetStaves.keys()]);
  for (const staffId of allStaffIds) {
    const staffName = staffMap.get(staffId)?.displayName ?? `Staff ${staffId}`;
    const bMeasures = baseStaves.get(staffId)
      ? getChildElements(baseStaves.get(staffId)!, 'Measure')
      : [];
    const tMeasures = targetStaves.get(staffId)
      ? getChildElements(targetStaves.get(staffId)!, 'Measure')
      : [];

    totalMeasuresBase = Math.max(totalMeasuresBase, bMeasures.length);
    totalMeasuresTarget = Math.max(totalMeasuresTarget, tMeasures.length);

    const maxLen = Math.max(bMeasures.length, tMeasures.length);
    for (let m = 0; m < maxLen; m++) {
      const bEl = bMeasures[m];
      const tEl = tMeasures[m];
      const bSum = bEl ? summarizeMeasure(bEl, staffId, m) : undefined;
      const tSum = tEl ? summarizeMeasure(tEl, staffId, m) : undefined;

      if (!bSum && tSum) {
        measureChanges.push({
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          kind: 'added',
          targetSummary: tSum.notesSummary,
          targetXml: tSum.rawXml,
        });
      } else if (bSum && !tSum) {
        measureChanges.push({
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          kind: 'removed',
          baseSummary: bSum.notesSummary,
          baseXml: bSum.rawXml,
        });
      } else if (bSum && tSum && bSum.canonicalXml !== tSum.canonicalXml) {
        measureChanges.push({
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          kind: 'modified',
          baseSummary: bSum.notesSummary,
          targetSummary: tSum.notesSummary,
          baseXml: bSum.rawXml,
          targetXml: tSum.rawXml,
        });
      }
    }
  }

  return {
    staves,
    metadataChanges,
    measureChanges,
    totalMeasuresBase,
    totalMeasuresTarget,
  };
}
