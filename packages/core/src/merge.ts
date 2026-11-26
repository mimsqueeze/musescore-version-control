import {
  canonicalizeElement,
  extractHeaderTexts,
  extractMetadata,
  extractStaffInfos,
  formatXml,
  getChildElements,
  getFirstChildElement,
  getScoreElement,
  getScoreStaves,
  parseMscx,
  serializeNode,
  summarizeMeasure,
  type XmlDocument,
  type XmlElement,
} from './xml.js';
import type {
  AutoMergedChange,
  ConflictResolutionMap,
  MergeConflict,
  MergeResult,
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

  // Keep corresponding <metaTag> in sync so score file metadata matches engraved text
  const mappedMeta = HEADER_STYLE_TO_META[style];
  if (mappedMeta) {
    setMetadataTag(doc, mappedMeta, value);
  }
}

/**
 * Attempts a sub-measure voice-level 3-way merge when two branches modified
 * the same measure on the same staff. If they modified disjoint <voice> tracks
 * (e.g. Voice 1 melody vs Voice 2 accompaniment) and didn't change non-voice
 * measure children differently, returns a cleanly merged <Measure> element.
 */
function tryVoiceLevelMerge(
  targetDoc: XmlDocument,
  baseMeasure: XmlElement,
  oursMeasure: XmlElement,
  theirsMeasure: XmlElement
): XmlElement | null {
  const baseVoices = getChildElements(baseMeasure, 'voice');
  const oursVoices = getChildElements(oursMeasure, 'voice');
  const theirsVoices = getChildElements(theirsMeasure, 'voice');

  if (
    baseVoices.length < 2 ||
    oursVoices.length !== baseVoices.length ||
    theirsVoices.length !== baseVoices.length
  ) {
    return null;
  }

  // Ensure non-voice measure elements (barlines, layout breaks, repeats, etc.) don't conflict
  const nonVoiceKey = (m: XmlElement) =>
    getChildElements(m)
      .filter((c) => c.tagName !== 'voice')
      .map((c) => canonicalizeElement(c))
      .join('|');

  const baseNV = nonVoiceKey(baseMeasure);
  const oursNV = nonVoiceKey(oursMeasure);
  const theirsNV = nonVoiceKey(theirsMeasure);
  if (oursNV !== baseNV && theirsNV !== baseNV && oursNV !== theirsNV) {
    return null;
  }

  const chosenVoices: XmlElement[] = [];
  for (let v = 0; v < baseVoices.length; v++) {
    const bCan = canonicalizeElement(baseVoices[v]);
    const oCan = canonicalizeElement(oursVoices[v]);
    const tCan = canonicalizeElement(theirsVoices[v]);

    if (oCan === bCan && tCan === bCan) {
      chosenVoices.push(baseVoices[v]);
    } else if (oCan !== bCan && tCan === bCan) {
      chosenVoices.push(oursVoices[v]);
    } else if (oCan === bCan && tCan !== bCan) {
      chosenVoices.push(theirsVoices[v]);
    } else if (oCan === tCan) {
      chosenVoices.push(oursVoices[v]);
    } else {
      // Same voice edited differently -> cannot auto-merge at voice level
      return null;
    }
  }

  // Build merged measure using whichever branch changed non-voice elements (or base/ours)
  const templateMeasure =
    theirsNV !== baseNV && oursNV === baseNV ? theirsMeasure : oursMeasure;
  const merged = cloneIntoDoc(targetDoc, templateMeasure);

  // Replace <voice> elements with merged voices
  const existingVoices = getChildElements(merged, 'voice');
  existingVoices.forEach((vEl, idx) => {
    const replacement = cloneIntoDoc(targetDoc, chosenVoices[idx]);
    merged.replaceChild(replacement, vEl);
  });

  return merged;
}

/**
 * Performs a semantic 3-way AST merge across MuseScore Studio .mscx XML documents.
 *
 * - Auto-merges non-overlapping metadata edits.
 * - Auto-merges non-overlapping staff & measure edits (and disjoint voices inside a measure).
 * - Auto-merges clean measure appends at the end of a score.
 * - Surfaces structured MergeConflicts for overlapping edits, with optional resolution map
 *   to generate the final valid merged .mscx.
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

  // Output document starts as a clone of ours (preserving style/parts/layout)
  const outDoc = parseMscx(oursMscx);

  const staves = extractStaffInfos(outDoc);
  const staffMap = new Map(staves.map((s) => [s.id, s]));

  const autoMerged: AutoMergedChange[] = [];
  const conflicts: MergeConflict[] = [];
  const warnings: string[] = [];

  // 1a. Three-way merge engraved header text (<VBox><Text>: title, subtitle, composer, lyricist)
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
    const label = HEADER_STYLE_LABELS[style] ?? style;

    if (o === b && t === b) continue;
    if (o !== b && t === b) {
      setHeaderText(outDoc, style, o);
      autoMerged.push({
        id: `text:${style}`,
        source: 'ours',
        kind: 'text',
        textStyle: style,
        summary: `${label}: "${b}" -> "${o}" (ours)`,
      });
      continue;
    }
    if (o === b && t !== b) {
      setHeaderText(outDoc, style, t);
      autoMerged.push({
        id: `text:${style}`,
        source: 'theirs',
        kind: 'text',
        textStyle: style,
        summary: `${label}: "${b}" -> "${t}" (theirs)`,
      });
      continue;
    }
    if (o === t) {
      setHeaderText(outDoc, style, o);
      autoMerged.push({
        id: `text:${style}`,
        source: 'both-identical',
        kind: 'text',
        textStyle: style,
        summary: `${label}: both set to "${o}"`,
      });
      continue;
    }

    const conflictId = `text:${style}`;
    const choice = resolutions[conflictId];
    if (choice) {
      const chosenVal = choice === 'theirs' ? t : choice === 'base' ? b : o;
      setHeaderText(outDoc, style, chosenVal);
    } else {
      conflicts.push({
        id: conflictId,
        kind: 'text',
        textStyle: style,
        metaKey: mappedMeta,
        description: `Both branches modified ${label.toLowerCase()}`,
        baseSummary: b || '(empty)',
        oursSummary: o || '(empty)',
        theirsSummary: t || '(empty)',
        baseXml: baseHeaders.get(style)?.rawXml ?? `<Text><style>${style}</style><text>${b}</text></Text>`,
        oursXml: oursHeaders.get(style)?.rawXml ?? `<Text><style>${style}</style><text>${o}</text></Text>`,
        theirsXml: theirsHeaders.get(style)?.rawXml ?? `<Text><style>${style}</style><text>${t}</text></Text>`,
        warnings: [],
      });
    }
  }

  // 1b. Three-way merge remaining score metadata (<metaTag>) not already represented in <VBox>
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

    if (o === b && t === b) continue;
    if (o !== b && t === b) {
      autoMerged.push({
        id: `metadata:${key}`,
        source: 'ours',
        kind: 'metadata',
        summary: `Metadata "${key}": "${b}" -> "${o}" (ours)`,
      });
      continue;
    }
    if (o === b && t !== b) {
      setMetadataTag(outDoc, key, t);
      autoMerged.push({
        id: `metadata:${key}`,
        source: 'theirs',
        kind: 'metadata',
        summary: `Metadata "${key}": "${b}" -> "${t}" (theirs)`,
      });
      continue;
    }
    if (o === t) {
      autoMerged.push({
        id: `metadata:${key}`,
        source: 'both-identical',
        kind: 'metadata',
        summary: `Metadata "${key}": both set to "${o}"`,
      });
      continue;
    }

    const conflictId = `metadata:${key}`;
    const choice = resolutions[conflictId];
    if (choice) {
      const chosenVal = choice === 'theirs' ? t : choice === 'base' ? b : o;
      setMetadataTag(outDoc, key, chosenVal);
    } else {
      conflicts.push({
        id: conflictId,
        kind: 'metadata',
        metaKey: key,
        description: `Both branches modified metadata "${key}"`,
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

  // 2. Three-way merge staves & measures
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
        `Staff "${staffName}" (id=${staffId}) is not present in all three versions; keeping ours.`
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

      // Case A: Unchanged in both
      if (oCan === bCan && tCan === bCan) continue;

      // Case B: Only ours changed
      if (oCan !== bCan && tCan === bCan) {
        autoMerged.push({
          id: `staff-${staffId}:m-${m + 1}`,
          source: 'ours',
          kind: 'measure',
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          summary: `${staffName} m.${m + 1}: ${oSum?.notesSummary ?? '(removed)'}`,
        });
        continue;
      }

      // Case C: Only theirs changed -> apply theirs onto outStaffEl
      if (oCan === bCan && tCan !== bCan) {
        if (tEl && outMeasures[m]) {
          const imported = cloneIntoDoc(outDoc, tEl);
          outStaffEl.replaceChild(imported, outMeasures[m]);
          outMeasures[m] = imported;
        } else if (tEl && !outMeasures[m]) {
          const imported = cloneIntoDoc(outDoc, tEl);
          outStaffEl.appendChild(imported);
          outMeasures[m] = imported;
        } else if (!tEl && outMeasures[m]) {
          outStaffEl.removeChild(outMeasures[m]);
        }

        autoMerged.push({
          id: `staff-${staffId}:m-${m + 1}`,
          source: 'theirs',
          kind: 'measure',
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          summary: `${staffName} m.${m + 1}: ${tSum?.notesSummary ?? '(removed)'}`,
        });
        continue;
      }

      // Case D: Both made identical musical edits
      if (oCan === tCan) {
        autoMerged.push({
          id: `staff-${staffId}:m-${m + 1}`,
          source: 'both-identical',
          kind: 'measure',
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          summary: `${staffName} m.${m + 1}: identical edit (${oSum?.notesSummary ?? '(removed)'})`,
        });
        continue;
      }

      // Case E: Both modified same measure differently — try voice-level auto-merge first!
      if (bEl && oEl && tEl) {
        const voiceMerged = tryVoiceLevelMerge(outDoc, bEl, oEl, tEl);
        if (voiceMerged && outMeasures[m]) {
          outStaffEl.replaceChild(voiceMerged, outMeasures[m]);
          outMeasures[m] = voiceMerged;
          const mergedSum = summarizeMeasure(voiceMerged, staffId, m);
          autoMerged.push({
            id: `staff-${staffId}:m-${m + 1}`,
            source: 'both-identical',
            kind: 'voice',
            staffId,
            staffName,
            measureIndex: m,
            measureNumber: m + 1,
            summary: `${staffName} m.${m + 1}: auto-merged disjoint voices (${mergedSum.notesSummary})`,
          });
          continue;
        }
      }

      // Case F: True conflict!
      const conflictId = `staff-${staffId}:m-${m + 1}`;
      const conflictWarnings: string[] = [];
      if (
        bSum?.hasCrossMeasureSpanner ||
        oSum?.hasCrossMeasureSpanner ||
        tSum?.hasCrossMeasureSpanner
      ) {
        conflictWarnings.push(
          'Contains a cross-measure spanner (slur, tie, or hairpin). Verify adjacent barlines after resolving.'
        );
      }

      const choice = resolutions[conflictId];
      if (choice) {
        const chosenEl = choice === 'theirs' ? tEl : choice === 'base' ? bEl : oEl;
        if (chosenEl && outMeasures[m]) {
          const imported = cloneIntoDoc(outDoc, chosenEl);
          outStaffEl.replaceChild(imported, outMeasures[m]);
          outMeasures[m] = imported;
        } else if (chosenEl && !outMeasures[m]) {
          const imported = cloneIntoDoc(outDoc, chosenEl);
          outStaffEl.appendChild(imported);
          outMeasures[m] = imported;
        } else if (!chosenEl && outMeasures[m]) {
          outStaffEl.removeChild(outMeasures[m]);
        }
      } else {
        conflicts.push({
          id: conflictId,
          kind: 'measure',
          staffId,
          staffName,
          measureIndex: m,
          measureNumber: m + 1,
          description: `Both branches edited ${staffName}, measure ${m + 1}`,
          baseSummary: bSum?.notesSummary ?? '(measure absent)',
          oursSummary: oSum?.notesSummary ?? '(measure removed)',
          theirsSummary: tSum?.notesSummary ?? '(measure removed)',
          baseXml: bEl ? serializeNode(bEl) : '',
          oursXml: oEl ? serializeNode(oEl) : '',
          theirsXml: tEl ? serializeNode(tEl) : '',
          warnings: conflictWarnings,
        });
      }
    }
  }

  // Also check if VBox title/composer changed on Staff 1 in theirs only
  const mergedMscx = formatXml(serializeNode(outDoc));

  return {
    status: conflicts.length === 0 ? 'clean' : 'conflicts',
    mergedMscx,
    autoMerged,
    conflicts,
    warnings,
    staves,
    measureCount: maxMeasureCount,
  };
}
