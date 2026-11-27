import {
  extractHeaderTexts,
  extractMetadata,
  extractStaffInfos,
  formatXml,
  getChildElements,
  getFirstChildElement,
  getScoreElement,
  getScoreStaves,
  hasCrossMeasureSpanner,
  parseMscx,
  serializeNode,
  summarizeMeasure,
  type XmlDocument,
  type XmlElement,
} from './xml.js';
import type {
  ConflictResolutionMap,
  MergeConflict,
  MergeResult,
  ReviewChangeType,
} from './types.js';

const HEADER_STYLE_TO_META: Record<string, string> = {
  title: 'workTitle',
  composer: 'composer',
  lyricist: 'lyricist',
};

const HEADER_STYLE_LABELS: Record<string, string> = {
  title: 'Score Title',
  subtitle: 'Subtitle',
  composer: 'Composer',
  lyricist: 'Lyricist',
};

function cloneIntoDoc(targetDoc: XmlDocument, sourceNode: XmlElement): XmlElement {
  return targetDoc.importNode(sourceNode, true) as XmlElement;
}

function setMetadataTag(doc: XmlDocument, key: string, value: string): void {
  const scoreEl = getScoreElement(doc);
  const existing = getChildElements(scoreEl, 'metaTag').find(
    (el) => el.getAttribute('name') === key
  );
  if (existing) {
    while (existing.firstChild) {
      existing.removeChild(existing.firstChild);
    }
    if (value.length > 0) {
      existing.appendChild(doc.createTextNode(value));
    }
  } else {
    const newTag = doc.createElement('metaTag');
    newTag.setAttribute('name', key);
    if (value.length > 0) {
      newTag.appendChild(doc.createTextNode(value));
    }
    scoreEl.appendChild(newTag);
  }
}

function setHeaderText(doc: XmlDocument, style: string, value: string): void {
  const firstStaff = getScoreStaves(doc)[0];
  if (firstStaff) {
    let vbox = getFirstChildElement(firstStaff, 'VBox');
    if (!vbox && value.length > 0) {
      vbox = doc.createElement('VBox');
      const h = doc.createElement('height');
      h.appendChild(doc.createTextNode('10'));
      vbox.appendChild(h);
      firstStaff.insertBefore(vbox, firstStaff.firstChild);
    }
    if (vbox) {
      const existing = getChildElements(vbox, 'Text').find((t) => {
        const s = getFirstChildElement(t, 'style');
        return s ? s.textContent?.trim() === style : false;
      });
      if (existing) {
        let contentEl = getFirstChildElement(existing, 'text');
        if (!contentEl) {
          contentEl = doc.createElement('text');
          existing.appendChild(contentEl);
        }
        while (contentEl.firstChild) {
          contentEl.removeChild(contentEl.firstChild);
        }
        if (value.length > 0) {
          contentEl.appendChild(doc.createTextNode(value));
        }
      } else if (value.length > 0) {
        const textEl = doc.createElement('Text');
        const styleEl = doc.createElement('style');
        styleEl.appendChild(doc.createTextNode(style));
        const contentEl = doc.createElement('text');
        contentEl.appendChild(doc.createTextNode(value));
        textEl.appendChild(styleEl);
        textEl.appendChild(contentEl);
        vbox.appendChild(textEl);
      }
    }
  }

  const mappedMeta = HEADER_STYLE_TO_META[style];
  if (mappedMeta) {
    setMetadataTag(doc, mappedMeta, value);
  }
}

function classifyChange(b: string, o: string, t: string): ReviewChangeType | null {
  if (o === b && t === b) return null;
  if (o !== b && t === b) return 'ours-only';
  if (o === b && t !== b) return 'theirs-only';
  if (o === t) return 'both-identical';
  return 'conflict';
}

/**
 * Performs a manual 3-way musical merge across MuseScore Studio .mscx XML documents.
 *
 * No musical or text edits are auto-merged silently:
 * - Starts from Base (source of truth) and surfaces every modified header text, metadata key,
 *   or (staff, measure) as an explicit review item:
 *   - 'ours-only' / 'theirs-only': compare incoming change vs. Base and Accept or Keep Base.
 *   - 'conflict': 3-way choice between Base, Ours, or Theirs.
 * - Ignores volatile <eid> churn via canonical XML comparison.
 */
export function mergeScores(
  baseMscx: string,
  oursMscx: string,
  theirsMscx: string,
  resolutions: ConflictResolutionMap = {}
): MergeResult {
  const baseDoc = parseMscx(baseMscx);
  const oursDoc = parseMscx(oursMscx);
  const theirsDoc = parseMscx(theirsMscx);

  // Output document starts from Base (source of truth) so nothing changes until manually accepted
  const outDoc = parseMscx(baseMscx);

  const staves = extractStaffInfos(outDoc);
  const staffMap = new Map(staves.map((s) => [s.id, s]));

  const conflicts: MergeConflict[] = [];
  const warnings: string[] = [];

  // 1a. Manual 3-way review for engraved header text (<VBox><Text>: title, subtitle, composer, lyricist)
  const baseHeaders = new Map(extractHeaderTexts(baseDoc).map((h) => [h.style, h]));
  const oursHeaders = new Map(extractHeaderTexts(oursDoc).map((h) => [h.style, h]));
  const theirsHeaders = new Map(extractHeaderTexts(theirsDoc).map((h) => [h.style, h]));
  const allHeaderStyles = new Set([
    ...baseHeaders.keys(),
    ...oursHeaders.keys(),
    ...theirsHeaders.keys(),
  ]);
  const handledMetaKeys = new Set<string>();

  for (const style of allHeaderStyles) {
    const mappedMeta = HEADER_STYLE_TO_META[style];
    if (mappedMeta) handledMetaKeys.add(mappedMeta);

    const b = baseHeaders.get(style)?.text ?? '';
    const o = oursHeaders.get(style)?.text ?? '';
    const t = theirsHeaders.get(style)?.text ?? '';
    const changeType = classifyChange(b, o, t);
    if (!changeType) continue;

    const label = HEADER_STYLE_LABELS[style] ?? style;
    const conflictId = `text:${style}`;
    const choice = resolutions[conflictId];

    if (choice) {
      const chosenVal = choice === 'theirs' ? t : choice === 'ours' ? o : b;
      setHeaderText(outDoc, style, chosenVal);
    } else {
      const description =
        changeType === 'conflict'
          ? `Both branches modified ${label.toLowerCase()} (choose Base, Ours, or Theirs)`
          : changeType === 'ours-only'
            ? `Proposed edit to ${label.toLowerCase()} from Ours`
            : changeType === 'theirs-only'
              ? `Proposed edit to ${label.toLowerCase()} from Theirs`
              : `Both branches proposed the same ${label.toLowerCase()}`;

      conflicts.push({
        id: conflictId,
        kind: 'text',
        changeType,
        textStyle: style,
        metaKey: mappedMeta,
        description,
        baseSummary: b || '(empty)',
        oursSummary: o || '(empty)',
        theirsSummary: t || '(empty)',
        baseXml:
          baseHeaders.get(style)?.rawXml ??
          `<Text><style>${style}</style><text>${b}</text></Text>`,
        oursXml:
          oursHeaders.get(style)?.rawXml ??
          `<Text><style>${style}</style><text>${o}</text></Text>`,
        theirsXml:
          theirsHeaders.get(style)?.rawXml ??
          `<Text><style>${style}</style><text>${t}</text></Text>`,
        warnings: [],
      });
    }
  }

  // 1b. Manual 3-way review for remaining score metadata (<metaTag>) not in <VBox>
  const baseMeta = extractMetadata(baseDoc);
  const oursMeta = extractMetadata(oursDoc);
  const theirsMeta = extractMetadata(theirsDoc);
  const allMetaKeys = new Set([
    ...Object.keys(baseMeta),
    ...Object.keys(oursMeta),
    ...Object.keys(theirsMeta),
  ]);

  for (const key of Array.from(allMetaKeys).sort()) {
    if (handledMetaKeys.has(key)) continue;
    const b = baseMeta[key] ?? '';
    const o = oursMeta[key] ?? '';
    const t = theirsMeta[key] ?? '';
    const changeType = classifyChange(b, o, t);
    if (!changeType) continue;

    const conflictId = `metadata:${key}`;
    const choice = resolutions[conflictId];

    if (choice) {
      const chosenVal = choice === 'theirs' ? t : choice === 'ours' ? o : b;
      setMetadataTag(outDoc, key, chosenVal);
    } else {
      const description =
        changeType === 'conflict'
          ? `Both branches modified metadata "${key}"`
          : changeType === 'ours-only'
            ? `Proposed metadata "${key}" change from Ours`
            : changeType === 'theirs-only'
              ? `Proposed metadata "${key}" change from Theirs`
              : `Both branches set metadata "${key}" identically`;

      conflicts.push({
        id: conflictId,
        kind: 'metadata',
        changeType,
        metaKey: key,
        description,
        baseSummary: b || '(empty)',
        oursSummary: o || '(empty)',
        theirsSummary: t || '(empty)',
        baseXml: `<metaTag name="${key}">${b}</metaTag>`,
        oursXml: `<metaTag name="${key}">${o}</metaTag>`,
        theirsXml: `<metaTag name="${key}">${t}</metaTag>`,
        warnings: [],
      });
    }
  }

  // 2. Manual 3-way review across staves & measures
  const baseStaves = new Map(
    getScoreStaves(baseDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );
  const oursStaves = new Map(
    getScoreStaves(oursDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );
  const theirsStaves = new Map(
    getScoreStaves(theirsDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );
  const outStaves = new Map(
    getScoreStaves(outDoc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s])
  );

  let maxMeasureCount = 0;

  for (const [staffId, outStaffEl] of outStaves.entries()) {
    const staffInfo = staffMap.get(staffId);
    const staffName = staffInfo?.displayName ?? `Staff ${staffId}`;

    const baseStaffEl = baseStaves.get(staffId);
    const oursStaffEl = oursStaves.get(staffId);
    const theirsStaffEl = theirsStaves.get(staffId);

    if (!baseStaffEl || !oursStaffEl || !theirsStaffEl) {
      warnings.push(
        `Staff "${staffName}" (id=${staffId}) is not present in all three versions; keeping Base.`
      );
      continue;
    }

    const baseMeasures = getChildElements(baseStaffEl, 'Measure');
    const oursMeasures = getChildElements(oursStaffEl, 'Measure');
    const theirsMeasures = getChildElements(theirsStaffEl, 'Measure');
    const outMeasures = getChildElements(outStaffEl, 'Measure');

    const totalMeasures = Math.max(
      baseMeasures.length,
      oursMeasures.length,
      theirsMeasures.length
    );
    maxMeasureCount = Math.max(maxMeasureCount, totalMeasures);

    interface ChangedMeasureEntry {
      m: number;
      changeType: ReviewChangeType;
      bEl?: XmlElement;
      oEl?: XmlElement;
      tEl?: XmlElement;
      bSum?: ReturnType<typeof summarizeMeasure>;
      oSum?: ReturnType<typeof summarizeMeasure>;
      tSum?: ReturnType<typeof summarizeMeasure>;
    }

    const changedEntries: ChangedMeasureEntry[] = [];
    for (let m = 0; m < totalMeasures; m++) {
      const bEl = baseMeasures[m];
      const oEl = oursMeasures[m];
      const tEl = theirsMeasures[m];

      const bSum = bEl ? summarizeMeasure(bEl, staffId, m) : undefined;
      const oSum = oEl ? summarizeMeasure(oEl, staffId, m) : undefined;
      const tSum = tEl ? summarizeMeasure(tEl, staffId, m) : undefined;

      const bCan = bSum?.canonicalXml ?? '__MISSING__';
      const oCan = oSum?.canonicalXml ?? '__MISSING__';
      const tCan = tSum?.canonicalXml ?? '__MISSING__';

      const changeType = classifyChange(bCan, oCan, tCan);
      if (!changeType) continue;

      changedEntries.push({ m, changeType, bEl, oEl, tEl, bSum, oSum, tSum });
    }

    // Coalesce contiguous measures with the same changeType into a single musical phrase
    const groups: ChangedMeasureEntry[][] = [];
    for (const entry of changedEntries) {
      const lastGroup = groups[groups.length - 1];
      if (
        lastGroup &&
        lastGroup[0].changeType === entry.changeType &&
        lastGroup[lastGroup.length - 1].m === entry.m - 1
      ) {
        lastGroup.push(entry);
      } else {
        groups.push([entry]);
      }
    }

    for (const group of groups) {
      const first = group[0];
      const last = group[group.length - 1];
      const isPhrase = group.length > 1;
      const conflictId = isPhrase
        ? `staff-${staffId}:m-${first.m + 1}-${last.m + 1}`
        : `staff-${staffId}:m-${first.m + 1}`;
      const choice = resolutions[conflictId];

      if (choice) {
        for (const item of group) {
          const chosenEl =
            choice === 'theirs' ? item.tEl : choice === 'ours' ? item.oEl : item.bEl;
          if (chosenEl && outMeasures[item.m]) {
            const imported = cloneIntoDoc(outDoc, chosenEl);
            outStaffEl.replaceChild(imported, outMeasures[item.m]);
            outMeasures[item.m] = imported;
          } else if (chosenEl && !outMeasures[item.m]) {
            const imported = cloneIntoDoc(outDoc, chosenEl);
            outStaffEl.appendChild(imported);
            outMeasures[item.m] = imported;
          } else if (!chosenEl && outMeasures[item.m]) {
            outStaffEl.removeChild(outMeasures[item.m]);
          }
        }
      } else {
        const hasSpanner = group.some(
          (item) =>
            (item.bEl && hasCrossMeasureSpanner(item.bEl, item.m, first.m, last.m)) ||
            (item.oEl && hasCrossMeasureSpanner(item.oEl, item.m, first.m, last.m)) ||
            (item.tEl && hasCrossMeasureSpanner(item.tEl, item.m, first.m, last.m))
        );
        const conflictWarnings = hasSpanner
          ? [
              'Contains a cross-measure spanner (slur, tie, or hairpin). Verify adjacent barlines after resolving.',
            ]
          : [];

        const rangeLabel = isPhrase
          ? `${group.length}-bar phrase (mm. ${first.m + 1}–${last.m + 1})`
          : `measure ${first.m + 1}`;

        const description =
          first.changeType === 'conflict'
            ? `Both branches edited ${staffName} ${rangeLabel}`
            : first.changeType === 'ours-only'
              ? `Proposed edit to ${staffName} ${rangeLabel}`
              : first.changeType === 'theirs-only'
                ? `Proposed edit to ${staffName} ${rangeLabel}`
                : `Both branches made the same edit to ${staffName} ${rangeLabel}`;

        const summarizeGroup = (
          picker: (item: ChangedMeasureEntry) => ReturnType<typeof summarizeMeasure> | undefined,
          fallback: string
        ) => {
          if (!isPhrase) return picker(first)?.notesSummary ?? fallback;
          const preview = group
            .slice(0, 2)
            .map((it) => `m.${it.m + 1}: ${picker(it)?.notesSummary ?? fallback}`)
            .join('  ·  ');
          return group.length > 2 ? `${preview}  (+${group.length - 2} more bars)` : preview;
        };

        conflicts.push({
          id: conflictId,
          kind: 'measure',
          changeType: first.changeType,
          staffId,
          staffName,
          measureIndex: first.m,
          measureNumber: first.m + 1,
          endMeasureIndex: last.m,
          endMeasureNumber: last.m + 1,
          description,
          baseSummary: summarizeGroup((it) => it.bSum, '(measure absent)'),
          oursSummary: summarizeGroup((it) => it.oSum, '(measure removed)'),
          theirsSummary: summarizeGroup((it) => it.tSum, '(measure removed)'),
          baseXml: group.map((it) => (it.bEl ? serializeNode(it.bEl) : '')).join('\n'),
          oursXml: group.map((it) => (it.oEl ? serializeNode(it.oEl) : '')).join('\n'),
          theirsXml: group.map((it) => (it.tEl ? serializeNode(it.tEl) : '')).join('\n'),
          warnings: conflictWarnings,
        });
      }
    }
  }

  // Order conflicts chronologically through the score:
  // 1) Header text (Title, Composer, ...) -> 2) Metadata -> 3) Measures by starting measure
  // ascending (tie-breaking top-to-bottom by staff order, then shorter phrase first).
  const staffOrder = new Map(staves.map((s, idx) => [s.id, idx]));
  const kindRank = (kind: MergeConflict['kind']) =>
    kind === 'text' ? 0 : kind === 'metadata' ? 1 : 2;
  conflicts.sort((a, b) => {
    const ka = kindRank(a.kind);
    const kb = kindRank(b.kind);
    if (ka !== kb) return ka - kb;
    if (a.kind === 'measure' && b.kind === 'measure') {
      const ma = a.measureIndex ?? 0;
      const mb = b.measureIndex ?? 0;
      if (ma !== mb) return ma - mb;
      const sa = staffOrder.get(a.staffId ?? '') ?? 999;
      const sb = staffOrder.get(b.staffId ?? '') ?? 999;
      if (sa !== sb) return sa - sb;
      return (a.endMeasureIndex ?? ma) - (b.endMeasureIndex ?? mb);
    }
    return 0;
  });

  const mergedMscx = formatXml(serializeNode(outDoc));

  return {
    status: conflicts.length === 0 ? 'clean' : 'pending-review',
    mergedMscx,
    conflicts,
    warnings,
    staves,
    measureCount: maxMeasureCount,
  };
}
