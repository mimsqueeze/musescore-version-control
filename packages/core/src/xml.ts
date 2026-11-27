import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
  type Node as XmlNode,
} from '@xmldom/xmldom';
import type { MeasureSummary, StaffInfo } from './types.js';

export type { XmlDocument, XmlElement, XmlNode };

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export function parseMscx(xml: string): XmlDocument {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  if (!doc || !doc.documentElement) {
    throw new Error('Failed to parse MSCX XML document.');
  }
  return doc;
}

export function serializeNode(node: XmlNode): string {
  return new XMLSerializer().serializeToString(node);
}

/**
 * Formats an XML document deterministically with LF line endings and 2-space indentation.
 * Preserves text content inside leaf elements cleanly for readable Git diffs.
 */
export function formatXml(xml: string): string {
  const doc = parseMscx(xml);
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  function renderElement(el: XmlElement, depth: number): void {
    const indent = '  '.repeat(depth);
    const attrs: string[] = [];
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      attrs.push(`${attr.name}="${escapeXmlAttr(attr.value)}"`);
    }
    const attrStr = attrs.length > 0 ? ' ' + attrs.join(' ') : '';

    const elementChildren = getChildElements(el);
    const textContent = getDirectText(el);

    if (elementChildren.length === 0 && textContent.length === 0) {
      lines.push(`${indent}<${el.tagName}${attrStr}/>`);
      return;
    }

    if (elementChildren.length === 0) {
      lines.push(`${indent}<${el.tagName}${attrStr}>${escapeXmlText(textContent)}</${el.tagName}>`);
      return;
    }

    lines.push(`${indent}<${el.tagName}${attrStr}>`);
    for (const child of elementChildren) {
      renderElement(child, depth + 1);
    }
    lines.push(`${indent}</${el.tagName}>`);
  }

  if (!doc.documentElement) {
    throw new Error('Empty XML document.');
  }
  renderElement(doc.documentElement, 0);
  return lines.join('\n') + '\n';
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getChildElements(parent: XmlNode, tagName?: string): XmlElement[] {
  const result: XmlElement[] = [];
  const children = parent.childNodes;
  if (!children) return result;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === ELEMENT_NODE) {
      const el = child as XmlElement;
      if (!tagName || el.tagName === tagName) {
        result.push(el);
      }
    }
  }
  return result;
}

export function getFirstChildElement(parent: XmlNode, tagName: string): XmlElement | undefined {
  const children = parent.childNodes;
  if (!children) return undefined;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === ELEMENT_NODE && (child as XmlElement).tagName === tagName) {
      return child as XmlElement;
    }
  }
  return undefined;
}

export function getDirectText(el: XmlElement): string {
  let out = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === TEXT_NODE) {
      out += child.nodeValue ?? '';
    }
  }
  return out.trim();
}

export function getScoreElement(doc: XmlDocument): XmlElement {
  if (!doc.documentElement) {
    throw new Error('Empty MSCX document.');
  }
  const scoreEl = getFirstChildElement(doc.documentElement, 'Score');
  if (!scoreEl) {
    throw new Error('MSCX document does not contain a top-level <Score> element.');
  }
  return scoreEl;
}

/**
 * Extracts all top-level <Staff id="N"> musical staff elements from <Score>.
 */
export function getScoreStaves(doc: XmlDocument): XmlElement[] {
  const scoreEl = getScoreElement(doc);
  return getChildElements(scoreEl, 'Staff');
}

/**
 * Extracts instrument/staff metadata by matching <Part> declarations to <Staff id="N">.
 */
export function extractStaffInfos(doc: XmlDocument): StaffInfo[] {
  const scoreEl = getScoreElement(doc);
  const parts = getChildElements(scoreEl, 'Part');
  const infos: StaffInfo[] = [];

  for (const part of parts) {
    const staffDefs = getChildElements(part, 'Staff');
    const instrument = getFirstChildElement(part, 'Instrument');
    const trackNameEl = getFirstChildElement(part, 'trackName');
    const longNameEl = instrument ? getFirstChildElement(instrument, 'longName') : undefined;
    const shortNameEl = instrument ? getFirstChildElement(instrument, 'shortName') : undefined;

    const partName =
      (longNameEl ? getDirectText(longNameEl) : '') ||
      (trackNameEl ? getDirectText(trackNameEl) : '') ||
      'Instrument';
    const shortName =
      (shortNameEl ? getDirectText(shortNameEl) : '') || partName.slice(0, 4);

    staffDefs.forEach((sDef, idx) => {
      const id = sDef.getAttribute('id') ?? String(infos.length + 1);
      const displayName =
        staffDefs.length > 1 ? `${partName} (Staff ${idx + 1})` : partName;
      infos.push({
        id,
        partName,
        shortName,
        staffIndexInPart: idx,
        partStaffCount: staffDefs.length,
        displayName,
      });
    });
  }

  // Fallback if <Part> definitions are omitted in a minimal test score
  if (infos.length === 0) {
    const scoreStaves = getScoreStaves(doc);
    scoreStaves.forEach((s, idx) => {
      const id = s.getAttribute('id') ?? String(idx + 1);
      infos.push({
        id,
        partName: `Staff ${id}`,
        shortName: `St.${id}`,
        staffIndexInPart: 0,
        partStaffCount: 1,
        displayName: `Staff ${id}`,
      });
    });
  }

  return infos;
}

/**
 * Extracts <metaTag name="..."> key/value pairs from <Score>.
 */
export function extractMetadata(doc: XmlDocument): Record<string, string> {
  const scoreEl = getScoreElement(doc);
  const metaTags = getChildElements(scoreEl, 'metaTag');
  const meta: Record<string, string> = {};
  for (const tag of metaTags) {
    const name = tag.getAttribute('name');
    if (name) {
      meta[name] = getDirectText(tag);
    }
  }
  return meta;
}

export interface HeaderTextEntry {
  style: string;
  text: string;
  rawXml: string;
}

/**
 * Extracts engraved header <Text> elements (title, subtitle, composer, lyricist)
 * from the <VBox> frame on the first staff of a MuseScore document.
 */
export function extractHeaderTexts(doc: XmlDocument): HeaderTextEntry[] {
  const staves = getScoreStaves(doc);
  const firstStaff = staves[0];
  if (!firstStaff) return [];

  const vbox = getFirstChildElement(firstStaff, 'VBox');
  if (!vbox) return [];

  const entries: HeaderTextEntry[] = [];
  for (const textEl of getChildElements(vbox, 'Text')) {
    const styleEl = getFirstChildElement(textEl, 'style');
    const contentEl = getFirstChildElement(textEl, 'text');
    const style = styleEl ? getDirectText(styleEl) : '';
    const text = contentEl ? getDirectText(contentEl) : '';
    if (style) {
      entries.push({
        style,
        text,
        rawXml: serializeNode(textEl),
      });
    }
  }
  return entries;
}

/**
 * Strips volatile non-semantic tags (like <eid>) and normalizes whitespace
 * so musical equivalence checks ignore MuseScore internal ID churn.
 */
const VOLATILE_TAGS = new Set(['eid', 'linkedMain', 'visible']);

export function canonicalizeElement(el: XmlElement): string {
  function walk(node: XmlElement): string {
    const attrs: string[] = [];
    for (let i = 0; i < node.attributes.length; i++) {
      const attr = node.attributes[i];
      attrs.push(`${attr.name}=${JSON.stringify(attr.value)}`);
    }
    attrs.sort();

    const childParts: string[] = [];
    const childEls = getChildElements(node);
    for (const child of childEls) {
      if (VOLATILE_TAGS.has(child.tagName)) continue;
      childParts.push(walk(child));
    }

    const text = childEls.length === 0 ? getDirectText(node) : '';
    const attrPart = attrs.length > 0 ? `(${attrs.join(',')})` : '';
    const body = childParts.length > 0 ? childParts.join('') : text;
    return `<${node.tagName}${attrPart}>${body}</${node.tagName}>`;
  }

  return walk(el);
}

// Tonal Pitch Class (TPC) table used by MuseScore (-1..33)
const TPC_NAMES: Record<number, string> = {
  '-1': 'Fbb', 0: 'Cbb', 1: 'Gbb', 2: 'Dbb', 3: 'Abb', 4: 'Ebb', 5: 'Bbb',
  6: 'Fb', 7: 'Cb', 8: 'Gb', 9: 'Db', 10: 'Ab', 11: 'Eb', 12: 'Bb',
  13: 'F', 14: 'C', 15: 'G', 16: 'D', 17: 'A', 18: 'E', 19: 'B',
  20: 'F#', 21: 'C#', 22: 'G#', 23: 'D#', 24: 'A#', 25: 'E#', 26: 'B#',
  27: 'F##', 28: 'C##', 29: 'G##', 30: 'D##', 31: 'A##', 32: 'E##', 33: 'B##',
};

const CHROMATIC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const DURATION_SHORT: Record<string, string> = {
  measure: 'm',
  long: 'L',
  breve: 'B',
  whole: 'w',
  half: 'h',
  quarter: 'q',
  eighth: '8',
  '16th': '16',
  '32nd': '32',
  '64th': '64',
};

function formatPitch(midiPitch: number, tpc?: number): string {
  const octave = Math.floor(midiPitch / 12) - 1;
  if (tpc !== undefined && TPC_NAMES[tpc]) {
    // Adjust octave edge cases like B#3 (midi 60) or Cb4 (midi 59)
    const name = TPC_NAMES[tpc];
    let adjOctave = octave;
    if (name.startsWith('B#') && midiPitch % 12 === 0) adjOctave -= 1;
    if (name.startsWith('Cb') && midiPitch % 12 === 11) adjOctave += 1;
    return `${name}${adjOctave}`;
  }
  const noteName = CHROMATIC_NAMES[((midiPitch % 12) + 12) % 12];
  return `${noteName}${octave}`;
}

export function hasCrossMeasureSpanner(
  measureEl: XmlElement,
  measureIndex = 0,
  rangeStart = measureIndex,
  rangeEnd = measureIndex
): boolean {
  const spanners = measureEl.getElementsByTagName('Spanner');
  for (let i = 0; i < spanners.length; i++) {
    const sp = spanners[i];
    const nextEl = getFirstChildElement(sp, 'next');
    const prevEl = getFirstChildElement(sp, 'prev');
    const refEl = nextEl ?? prevEl;
    if (refEl) {
      const loc = getFirstChildElement(refEl, 'location');
      if (loc) {
        const measuresEl = getFirstChildElement(loc, 'measures');
        if (measuresEl) {
          const offset = Number(getDirectText(measuresEl));
          if (Number.isFinite(offset) && offset !== 0) {
            const targetMeasure = measureIndex + offset;
            if (targetMeasure < rangeStart || targetMeasure > rangeEnd) {
              return true;
            }
          }
        }
      }
    }
  }
  return false;
}

/**
 * Generates a concise musician-friendly summary of a <Measure> element,
 * e.g. "4/4 | [mf] C4(q) E4(q) G4(q) C5(q)".
 */
export function summarizeMeasure(
  measureEl: XmlElement,
  staffId: string,
  measureIndex: number
): MeasureSummary {
  const voices = getChildElements(measureEl, 'voice');
  const voiceStrings: string[] = [];

  voices.forEach((voice, vIdx) => {
    const tokens: string[] = [];
    for (const child of getChildElements(voice)) {
      switch (child.tagName) {
        case 'TimeSig': {
          const n = getFirstChildElement(child, 'sigN');
          const d = getFirstChildElement(child, 'sigD');
          if (n && d) tokens.push(`${getDirectText(n)}/${getDirectText(d)}`);
          break;
        }
        case 'KeySig': {
          const acc = getFirstChildElement(child, 'concertKey') ?? getFirstChildElement(child, 'accidental');
          if (acc) {
            const val = Number(getDirectText(acc));
            if (val === 0) tokens.push('Key:C/Am');
            else if (val > 0) tokens.push(`Key:${val}#`);
            else tokens.push(`Key:${Math.abs(val)}b`);
          }
          break;
        }
        case 'Dynamic': {
          const sub = getFirstChildElement(child, 'subtype');
          if (sub) tokens.push(`[${getDirectText(sub)}]`);
          break;
        }
        case 'Tempo': {
          const tEl = getFirstChildElement(child, 'tempo');
          if (tEl) {
            const bpm = Math.round(Number(getDirectText(tEl)) * 60);
            tokens.push(`♩=${bpm}`);
          }
          break;
        }
        case 'Rest': {
          const durEl = getFirstChildElement(child, 'durationType');
          const dur = durEl ? getDirectText(durEl) : 'quarter';
          if (dur === 'measure') {
            tokens.push('Measure Rest');
          } else {
            const dotsEl = getFirstChildElement(child, 'dots');
            const dots = dotsEl ? '.'.repeat(Number(getDirectText(dotsEl))) : '';
            tokens.push(`R(${DURATION_SHORT[dur] ?? dur}${dots})`);
          }
          break;
        }
        case 'Chord': {
          const durEl = getFirstChildElement(child, 'durationType');
          const dur = durEl ? getDirectText(durEl) : 'quarter';
          const dotsEl = getFirstChildElement(child, 'dots');
          const dots = dotsEl ? '.'.repeat(Number(getDirectText(dotsEl))) : '';
          const notes = getChildElements(child, 'Note');
          const noteNames = notes.map((n) => {
            const pEl = getFirstChildElement(n, 'pitch');
            const tpcEl = getFirstChildElement(n, 'tpc');
            const pitch = pEl ? Number(getDirectText(pEl)) : 60;
            const tpc = tpcEl ? Number(getDirectText(tpcEl)) : undefined;
            return formatPitch(pitch, tpc);
          });
          const arts = getChildElements(child, 'Articulation')
            .map((a) => getFirstChildElement(a, 'subtype'))
            .filter(Boolean)
            .map((s) => getDirectText(s!));
          const pitchPart = noteNames.length > 1 ? `[${noteNames.join(',')}]` : noteNames[0] ?? '?';
          const artPart = arts.length > 0 ? `*${arts.join(',')}` : '';
          tokens.push(`${pitchPart}(${DURATION_SHORT[dur] ?? dur}${dots})${artPart}`);
          break;
        }
        case 'Spanner': {
          const type = child.getAttribute('type');
          if (type && getFirstChildElement(child, 'next')) {
            tokens.push(`<${type}>`);
          }
          break;
        }
        case 'StaffText':
        case 'SystemText':
        case 'Expression':
        case 'RehearsalMark': {
          const txtEl = getFirstChildElement(child, 'text');
          if (txtEl) {
            const label = getDirectText(txtEl);
            if (label) {
              tokens.push(
                child.tagName === 'RehearsalMark' ? `[${label}]` : `"${label}"`
              );
            }
          }
          break;
        }
      }
    }
    const text = tokens.length > 0 ? tokens.join(' ') : '(empty)';
    voiceStrings.push(voices.length > 1 ? `V${vIdx + 1}: ${text}` : text);
  });

  const eidEl = getFirstChildElement(measureEl, 'eid');
  return {
    staffId,
    measureIndex,
    measureNumber: measureIndex + 1,
    eid: eidEl ? getDirectText(eidEl) : undefined,
    canonicalXml: canonicalizeElement(measureEl),
    rawXml: serializeNode(measureEl),
    notesSummary: voiceStrings.join(' | ') || '(empty measure)',
    hasCrossMeasureSpanner: hasCrossMeasureSpanner(measureEl),
  };
}
