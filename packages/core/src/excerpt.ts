import {
  formatXml,
  getChildElements,
  getFirstChildElement,
  getScoreElement,
  getScoreStaves,
  parseMscx,
  serializeNode,
  type XmlElement,
} from './xml.js';

export interface ExcerptOptions {
  /** Staff ID to isolate (if omitted, slices all staves) */
  staffId?: string;
  /** 0-based start measure index (inclusive) */
  startMeasure: number;
  /** 0-based end measure index (inclusive) */
  endMeasure: number;
}

/**
 * Slices a range of measures from a full .mscx into a standalone, valid .mscx
 * suitable for fast SVG/PNG/MIDI rendering via MuseScore Studio CLI.
 *
 * Automatically carries forward the effective KeySig, TimeSig, and Clef
 * from earlier measures into the first sliced measure so the excerpt engraves
 * accurately even if sliced from the middle of a piece.
 */
export function buildMeasureExcerpt(fullMscx: string, options: ExcerptOptions): string {
  const doc = parseMscx(fullMscx);
  const scoreEl = getScoreElement(doc);

  // If isolating a single staff, keep only the <Part> owning that staff and remap staff id="1"
  const allParts = getChildElements(scoreEl, 'Part');
  const allStaves = getScoreStaves(doc);

  const targetStaffIds = options.staffId
    ? new Set([options.staffId])
    : new Set(allStaves.map((s, i) => s.getAttribute('id') ?? String(i + 1)));

  // Remove unrelated <Part> elements when isolating a staff
  if (options.staffId) {
    for (const part of allParts) {
      const partStaffDefs = getChildElements(part, 'Staff');
      const ownsTarget = partStaffDefs.some((sd) => sd.getAttribute('id') === options.staffId);
      if (!ownsTarget) {
        scoreEl.removeChild(part);
      } else if (partStaffDefs.length > 1) {
        // Keep only the targeted staff definition in a multi-staff part (e.g. Piano RH or LH)
        for (const sd of partStaffDefs) {
          if (sd.getAttribute('id') !== options.staffId) {
            part.removeChild(sd);
          } else {
            sd.setAttribute('id', '1');
          }
        }
      } else if (partStaffDefs.length === 1) {
        partStaffDefs[0].setAttribute('id', '1');
      }
    }
  }

  for (const staffEl of allStaves) {
    const sid = staffEl.getAttribute('id') ?? '1';
    if (!targetStaffIds.has(sid)) {
      scoreEl.removeChild(staffEl);
      continue;
    }

    if (options.staffId) {
      staffEl.setAttribute('id', '1');
    }

    // Remove VBox title header for crisp tight measure crops
    for (const vbox of getChildElements(staffEl, 'VBox')) {
      staffEl.removeChild(vbox);
    }

    const measures = getChildElements(staffEl, 'Measure');
    const start = Math.max(0, options.startMeasure);
    const end = Math.min(measures.length - 1, options.endMeasure);

    // Track last seen Clef, KeySig, TimeSig before `start`
    let lastClef: XmlElement | undefined;
    let lastKeySig: XmlElement | undefined;
    let lastTimeSig: XmlElement | undefined;

    for (let i = 0; i < start && i < measures.length; i++) {
      const v1 = getFirstChildElement(measures[i], 'voice');
      if (!v1) continue;
      for (const child of getChildElements(v1)) {
        if (child.tagName === 'Clef') lastClef = child;
        if (child.tagName === 'KeySig') lastKeySig = child;
        if (child.tagName === 'TimeSig') lastTimeSig = child;
      }
    }

    // Remove measures outside [start, end]
    for (let i = 0; i < measures.length; i++) {
      if (i < start || i > end) {
        staffEl.removeChild(measures[i]);
      }
    }

    // Inject carried-forward Clef / KeySig / TimeSig into the first kept measure if absent
    const keptMeasures = getChildElements(staffEl, 'Measure');
    if (keptMeasures.length > 0 && start > 0) {
      const firstMeasure = keptMeasures[0];
      // Show accurate measure number offset when starting mid-score
      const noOffset = doc.createElement('noOffset');
      noOffset.appendChild(doc.createTextNode(String(start)));
      firstMeasure.insertBefore(noOffset, firstMeasure.firstChild);

      const v1 = getFirstChildElement(firstMeasure, 'voice');
      if (v1) {
        const hasClef = Boolean(getFirstChildElement(v1, 'Clef'));
        const hasKey = Boolean(getFirstChildElement(v1, 'KeySig'));
        const hasTime = Boolean(getFirstChildElement(v1, 'TimeSig'));

        if (!hasTime && lastTimeSig) {
          v1.insertBefore(doc.importNode(lastTimeSig, true), v1.firstChild);
        }
        if (!hasKey && lastKeySig) {
          v1.insertBefore(doc.importNode(lastKeySig, true), v1.firstChild);
        }
        if (!hasClef && lastClef) {
          v1.insertBefore(doc.importNode(lastClef, true), v1.firstChild);
        }
      }
    }
  }

  return formatXml(serializeNode(doc));
}

/**
 * Converts any .mscx score into a single continuous horizontal panoramic system
 * (MuseScore "Continuous View" style) by stripping manual line/page breaks and
 * expanding <pageWidth> proportionally to the measure count while left-aligning
 * header text so the title sits immediately above measure 1.
 */
export function buildContinuousScore(fullMscx: string): string {
  const doc = parseMscx(fullMscx);
  const scoreEl = getScoreElement(doc);
  const staves = getScoreStaves(doc);

  let measureCount = 0;
  for (const staffEl of staves) {
    const measures = getChildElements(staffEl, 'Measure');
    measureCount = Math.max(measureCount, measures.length);
    for (const m of measures) {
      for (const lb of getChildElements(m, 'LayoutBreak')) {
        m.removeChild(lb);
      }
    }
  }

  let styleEl = getFirstChildElement(scoreEl, 'Style');
  if (!styleEl) {
    styleEl = doc.createElement('Style');
    scoreEl.insertBefore(styleEl, scoreEl.firstChild);
  }

  const widthInches = Math.max(11, Math.min(240, measureCount * 1.65 + 2.5));
  const heightInches = Math.max(4.6, 2.2 + staves.length * 1.35);

  const overrides: Record<string, string> = {
    pageWidth: widthInches.toFixed(2),
    pageHeight: heightInches.toFixed(2),
    pagePrintableWidth: (widthInches - 0.8).toFixed(2),
    pageEvenLeftMargin: '0.4',
    pageOddLeftMargin: '0.4',
    pageEvenTopMargin: '0.35',
    pageEvenBottomMargin: '0.35',
    pageOddTopMargin: '0.35',
    pageOddBottomMargin: '0.35',
    lastSystemFillLimit: '0',
    titleAlign: 'left,top',
    titlePosition: 'left',
    subTitleAlign: 'left,top',
    subTitlePosition: 'left',
    composerAlign: 'left,bottom',
    composerPosition: 'left',
    lyricistAlign: 'left,bottom',
    lyricistPosition: 'left',
  };

  for (const [tag, val] of Object.entries(overrides)) {
    const existing = getFirstChildElement(styleEl, tag);
    if (existing) {
      while (existing.firstChild) existing.removeChild(existing.firstChild);
      existing.appendChild(doc.createTextNode(val));
    } else {
      const el = doc.createElement(tag);
      el.appendChild(doc.createTextNode(val));
      styleEl.appendChild(el);
    }
  }

  return formatXml(serializeNode(doc));
}
