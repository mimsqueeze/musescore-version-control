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
  BranchMergeInput,
  ConflictResolutionMap,
  MergeConflict,
  MergeOption,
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

interface ItemAnalysis {
  /** Ids of branches whose content differs from base, in input order */
  proposers: string[];
  /** Distinct proposals: each lists the branch ids sharing that exact content */
  groups: Array<{ key: string; ids: string[] }>;
  changeType: ReviewChangeType | null;
}

/**
 * Compares each branch's content key against the shared base key (strict convergent merge:
 * every branch is diffed against the same `main` base).
 */
function analyzeItem(
  baseKey: string,
  branchKeys: Array<{ id: string; key: string }>
): ItemAnalysis {
  const proposers: string[] = [];
  const groups: Array<{ key: string; ids: string[] }> = [];
  for (const bk of branchKeys) {
    if (bk.key === baseKey) continue;
    proposers.push(bk.id);
    const g = groups.find((x) => x.key === bk.key);
    if (g) g.ids.push(bk.id);
    else groups.push({ key: bk.key, ids: [bk.id] });
  }
  if (proposers.length === 0) return { proposers, groups, changeType: null };
  let changeType: ReviewChangeType;
  if (groups.length > 1) changeType = 'conflict';
  else if (proposers.length > 1) changeType = 'both-identical';
  else {
    const idx = branchKeys.findIndex((b) => b.id === proposers[0]);
    changeType = idx === 1 ? 'theirs-only' : 'ours-only';
  }
  return { proposers, groups, changeType };
}

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  return labels.slice(0, -1).join(', ') + ' + ' + labels[labels.length - 1];
}

function chooseText(
  choice: string | undefined,
  baseVal: string,
  branchVals: Map<string, string>
): string {
  if (!choice || choice === 'base') return baseVal;
  return branchVals.get(choice) ?? baseVal;
}

function describeChange(
  changeType: ReviewChangeType,
  proposerCount: number,
  subject: string,
  optionLabels: string[],
  proposerLabels: string[]
): string {
  switch (changeType) {
    case 'conflict':
      return `${proposerCount === 2 ? 'Both' : 'Multiple'} branches modified ${subject} (choose ${optionLabels
        .slice(0, -1)
        .concat(`or ${optionLabels[optionLabels.length - 1]}`)
        .join(', ')})`;
    case 'both-identical':
      return `${proposerCount === 2 ? 'Both' : 'Multiple'} branches proposed the same ${subject}`;
    default:
      return `Proposed edit to ${subject} from ${joinLabels(proposerLabels)}`;
  }
}

/**
 * Performs a manual N-way musical merge across MuseScore Studio .mscx documents.
 *
 * Strict convergent model: every branch is compared against the SAME shared base (`main`).
 * No edit is auto-merged silently: every modified header text, metadata key, or
 * (staff, measure) phrase is surfaced as an explicit review item whose options are the
 * distinct branch proposals plus the base.
 */
export function mergeBranches(
  baseMscx: string,
  branches: BranchMergeInput[],
  resolutions: ConflictResolutionMap = {}
): MergeResult {
  const baseDoc = parseMscx(baseMscx);
  const branchDocs = branches.map((b) => ({ ...b, doc: parseMscx(b.mscx) }));
  const labelOf = new Map(branches.map((b) => [b.id, b.label]));

  // Output document starts from Base (source of truth) so nothing changes until manually accepted
  const outDoc = parseMscx(baseMscx);

  const staves = extractStaffInfos(outDoc);
  const staffMap = new Map(staves.map((s) => [s.id, s]));

  const conflicts: MergeConflict[] = [];
  const warnings: string[] = [];

  const legacyFields = (
    picker: (id: string) => { summary: string; xml: string },
    baseSummary: string,
    baseXml: string
  ) => {
    const first = branches[0] ? picker(branches[0].id) : { summary: '', xml: '' };
    const second = branches[1] ? picker(branches[1].id) : { summary: '', xml: '' };
    return {
      baseSummary,
      baseXml,
      oursSummary: first.summary,
      oursXml: first.xml,
      theirsSummary: second.summary,
      theirsXml: second.xml,
    };
  };

  // 1a. Manual review for engraved header text (<VBox><Text>: title, subtitle, composer, lyricist)
  const baseHeaders = new Map(extractHeaderTexts(baseDoc).map((h) => [h.style, h]));
  const branchHeaders = new Map(
    branchDocs.map((b) => [b.id, new Map(extractHeaderTexts(b.doc).map((h) => [h.style, h]))])
  );
  const allHeaderStyles = new Set<string>(baseHeaders.keys());
  for (const hm of branchHeaders.values()) for (const k of hm.keys()) allHeaderStyles.add(k);
  const handledMetaKeys = new Set<string>();

  for (const style of allHeaderStyles) {
    const mappedMeta = HEADER_STYLE_TO_META[style];
    if (mappedMeta) handledMetaKeys.add(mappedMeta);

    const b = baseHeaders.get(style)?.text ?? '';
    const vals = new Map(
      branches.map((br) => [br.id, branchHeaders.get(br.id)?.get(style)?.text ?? ''])
    );
    const analysis = analyzeItem(
      b,
      branches.map((br) => ({ id: br.id, key: vals.get(br.id) ?? '' }))
    );
    if (!analysis.changeType) continue;

    const label = HEADER_STYLE_LABELS[style] ?? style;
    const conflictId = `text:${style}`;
    const choice = resolutions[conflictId];

    if (choice) {
      setHeaderText(outDoc, style, chooseText(choice, b, vals));
      continue;
    }

    const xmlFor = (id: string, text: string) =>
      branchHeaders.get(id)?.get(style)?.rawXml ??
      `<Text><style>${style}</style><text>${text}</text></Text>`;
    const baseXml =
      baseHeaders.get(style)?.rawXml ?? `<Text><style>${style}</style><text>${b}</text></Text>`;

    const options: MergeOption[] = analysis.groups.map((g) => ({
      id: g.ids[0],
      label: joinLabels(g.ids.map((i) => labelOf.get(i) ?? i)),
      summary: vals.get(g.ids[0]) || '(empty)',
      xml: xmlFor(g.ids[0], vals.get(g.ids[0]) ?? ''),
      proposedBy: g.ids,
    }));
    options.push({ id: 'base', label: 'Base', summary: b || '(empty)', xml: baseXml, proposedBy: [] });

    conflicts.push({
      id: conflictId,
      kind: 'text',
      changeType: analysis.changeType,
      options,
      proposedBy: analysis.proposers,
      textStyle: style,
      metaKey: mappedMeta,
      description: describeChange(
        analysis.changeType,
        analysis.proposers.length,
        label.toLowerCase(),
        options.map((o) => o.label),
        analysis.proposers.map((i) => labelOf.get(i) ?? i)
      ),
      ...legacyFields(
        (id) => ({ summary: vals.get(id) || '(empty)', xml: xmlFor(id, vals.get(id) ?? '') }),
        b || '(empty)',
        baseXml
      ),
      warnings: [],
    });
  }

  // 1b. Manual review for remaining score metadata (<metaTag>) not in <VBox>
  const baseMeta = extractMetadata(baseDoc);
  const branchMetas = new Map(branchDocs.map((br) => [br.id, extractMetadata(br.doc)]));
  const allMetaKeys = new Set<string>(Object.keys(baseMeta));
  for (const m of branchMetas.values()) for (const k of Object.keys(m)) allMetaKeys.add(k);

  for (const key of Array.from(allMetaKeys).sort()) {
    if (handledMetaKeys.has(key)) continue;
    const b = baseMeta[key] ?? '';
    const vals = new Map(branches.map((br) => [br.id, branchMetas.get(br.id)?.[key] ?? '']));
    const analysis = analyzeItem(
      b,
      branches.map((br) => ({ id: br.id, key: vals.get(br.id) ?? '' }))
    );
    if (!analysis.changeType) continue;

    const conflictId = `metadata:${key}`;
    const choice = resolutions[conflictId];

    if (choice) {
      setMetadataTag(outDoc, key, chooseText(choice, b, vals));
      continue;
    }

    const options: MergeOption[] = analysis.groups.map((g) => ({
      id: g.ids[0],
      label: joinLabels(g.ids.map((i) => labelOf.get(i) ?? i)),
      summary: vals.get(g.ids[0]) || '(empty)',
      xml: `<metaTag name="${key}">${vals.get(g.ids[0]) ?? ''}</metaTag>`,
      proposedBy: g.ids,
    }));
    options.push({
      id: 'base',
      label: 'Base',
      summary: b || '(empty)',
      xml: `<metaTag name="${key}">${b}</metaTag>`,
      proposedBy: [],
    });

    conflicts.push({
      id: conflictId,
      kind: 'metadata',
      changeType: analysis.changeType,
      options,
      proposedBy: analysis.proposers,
      metaKey: key,
      description: describeChange(
        analysis.changeType,
        analysis.proposers.length,
        `metadata "${key}"`,
        options.map((o) => o.label),
        analysis.proposers.map((i) => labelOf.get(i) ?? i)
      ),
      ...legacyFields(
        (id) => ({
          summary: vals.get(id) || '(empty)',
          xml: `<metaTag name="${key}">${vals.get(id) ?? ''}</metaTag>`,
        }),
        b || '(empty)',
        `<metaTag name="${key}">${b}</metaTag>`
      ),
      warnings: [],
    });
  }

  // 2. Manual review across staves & measures
  const stavesById = (doc: XmlDocument) =>
    new Map(getScoreStaves(doc).map((s, idx) => [s.getAttribute('id') ?? String(idx + 1), s]));
  const baseStaves = stavesById(baseDoc);
  const branchStaves = branchDocs.map((b) => ({ id: b.id, staves: stavesById(b.doc) }));
  const outStaves = stavesById(outDoc);

  let maxMeasureCount = 0;

  for (const [staffId, outStaffEl] of outStaves.entries()) {
    const staffInfo = staffMap.get(staffId);
    const staffName = staffInfo?.displayName ?? `Staff ${staffId}`;

    const baseStaffEl = baseStaves.get(staffId);
    const branchStaffEls = branchStaves.map((b) => ({ id: b.id, el: b.staves.get(staffId) }));

    if (!baseStaffEl || branchStaffEls.some((b) => !b.el)) {
      warnings.push(
        `Staff "${staffName}" (id=${staffId}) is not present in all versions; keeping Base.`
      );
      continue;
    }

    const baseMeasures = getChildElements(baseStaffEl, 'Measure');
    const branchMeasures = branchStaffEls.map((b) => ({
      id: b.id,
      measures: getChildElements(b.el!, 'Measure'),
    }));
    const outMeasures = getChildElements(outStaffEl, 'Measure');

    const totalMeasures = Math.max(
      baseMeasures.length,
      ...branchMeasures.map((b) => b.measures.length)
    );
    maxMeasureCount = Math.max(maxMeasureCount, totalMeasures);

    interface ChangedMeasureEntry {
      m: number;
      changeType: ReviewChangeType;
      sig: string;
      analysis: ItemAnalysis;
      keys: Map<string, string>;
      bEl?: XmlElement;
      els: Map<string, XmlElement | undefined>;
      bSum?: ReturnType<typeof summarizeMeasure>;
      sums: Map<string, ReturnType<typeof summarizeMeasure> | undefined>;
    }

    const changedEntries: ChangedMeasureEntry[] = [];
    for (let m = 0; m < totalMeasures; m++) {
      const bEl = baseMeasures[m];
      const bSum = bEl ? summarizeMeasure(bEl, staffId, m) : undefined;
      const bCan = bSum?.canonicalXml ?? '__MISSING__';

      const els = new Map<string, XmlElement | undefined>();
      const sums = new Map<string, ReturnType<typeof summarizeMeasure> | undefined>();
      const keys = new Map<string, string>();
      for (const bm of branchMeasures) {
        const el = bm.measures[m];
        const sum = el ? summarizeMeasure(el, staffId, m) : undefined;
        els.set(bm.id, el);
        sums.set(bm.id, sum);
        keys.set(bm.id, sum?.canonicalXml ?? '__MISSING__');
      }

      const analysis = analyzeItem(
        bCan,
        branches.map((br) => ({ id: br.id, key: keys.get(br.id) ?? '__MISSING__' }))
      );
      if (!analysis.changeType) continue;

      changedEntries.push({
        m,
        changeType: analysis.changeType,
        sig: `${analysis.changeType}|${analysis.proposers.join(',')}`,
        analysis,
        keys,
        bEl,
        els,
        bSum,
        sums,
      });
    }

    // Coalesce contiguous measures with the same change signature into a single musical phrase
    const groups: ChangedMeasureEntry[][] = [];
    for (const entry of changedEntries) {
      const lastGroup = groups[groups.length - 1];
      if (
        lastGroup &&
        lastGroup[0].sig === entry.sig &&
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
            !choice || choice === 'base' || !item.els.has(choice)
              ? item.bEl
              : item.els.get(choice);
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
        continue;
      }

      const hasSpanner = group.some(
        (item) =>
          (item.bEl && hasCrossMeasureSpanner(item.bEl, item.m, first.m, last.m)) ||
          [...item.els.values()].some(
            (el) => el && hasCrossMeasureSpanner(el, item.m, first.m, last.m)
          )
      );
      const conflictWarnings = hasSpanner
        ? [
            'Contains a cross-measure spanner (slur, tie, or hairpin). Verify adjacent barlines after resolving.',
          ]
        : [];

      const rangeLabel = isPhrase
        ? `${group.length}-bar phrase (mm. ${first.m + 1}–${last.m + 1})`
        : `measure ${first.m + 1}`;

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
      const xmlForBranch = (id: string) =>
        group.map((it) => (it.els.get(id) ? serializeNode(it.els.get(id)!) : '')).join('\n');
      const summaryForBranch = (id: string) =>
        summarizeGroup((it) => it.sums.get(id), '(measure removed)');

      // Partition proposers whose content is identical across every measure in the phrase
      const optionGroups: Array<{ sig: string; ids: string[] }> = [];
      for (const pid of first.analysis.proposers) {
        const sig = group.map((it) => it.keys.get(pid)).join('\u0001');
        const og = optionGroups.find((x) => x.sig === sig);
        if (og) og.ids.push(pid);
        else optionGroups.push({ sig, ids: [pid] });
      }
      const options: MergeOption[] = optionGroups.map((og) => ({
        id: og.ids[0],
        label: joinLabels(og.ids.map((i) => labelOf.get(i) ?? i)),
        summary: summaryForBranch(og.ids[0]),
        xml: xmlForBranch(og.ids[0]),
        proposedBy: og.ids,
      }));
      options.push({
        id: 'base',
        label: 'Base',
        summary: summarizeGroup((it) => it.bSum, '(measure absent)'),
        xml: group.map((it) => (it.bEl ? serializeNode(it.bEl) : '')).join('\n'),
        proposedBy: [],
      });

      const changeType: ReviewChangeType =
        optionGroups.length > 1 ? 'conflict' : first.changeType === 'conflict' ? 'both-identical' : first.changeType;
      const description = describeChange(
        changeType,
        first.analysis.proposers.length,
        `${staffName} ${rangeLabel}`,
        options.map((o) => o.label),
        first.analysis.proposers.map((i) => labelOf.get(i) ?? i)
      );

      conflicts.push({
        id: conflictId,
        kind: 'measure',
        changeType,
        options,
        proposedBy: first.analysis.proposers,
        staffId,
        staffName,
        measureIndex: first.m,
        measureNumber: first.m + 1,
        endMeasureIndex: last.m,
        endMeasureNumber: last.m + 1,
        description,
        ...legacyFields(
          (id) => ({ summary: summaryForBranch(id), xml: xmlForBranch(id) }),
          summarizeGroup((it) => it.bSum, '(measure absent)'),
          group.map((it) => (it.bEl ? serializeNode(it.bEl) : '')).join('\n')
        ),
        warnings: conflictWarnings,
      });
    }
  }

  // Order conflicts chronologically through the score:
  // 1) Header text -> 2) Metadata -> 3) Measures by starting measure ascending
  // (tie-breaking top-to-bottom by staff order, then shorter phrase first).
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
    branches: branches.map((b) => ({ id: b.id, label: b.label })),
  };
}

/**
 * Backwards-compatible 3-way merge: `main`/base plus two branches (`ours`, `theirs`).
 */
export function mergeScores(
  baseMscx: string,
  oursMscx: string,
  theirsMscx: string,
  resolutions: ConflictResolutionMap = {}
): MergeResult {
  return mergeBranches(
    baseMscx,
    [
      { id: 'ours', label: 'Ours', mscx: oursMscx },
      { id: 'theirs', label: 'Theirs', mscx: theirsMscx },
    ],
    resolutions
  );
}
