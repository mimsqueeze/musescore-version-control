import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { DOMParser } from '@xmldom/xmldom';
import type { UnpackedScore } from './types.js';

const EPHEMERAL_PATTERNS = [
  /^viewsettings\.json$/i,
  /^audiosettings\.json$/i,
  /^Thumbnails\//i,
  /^score_style\.mss\.bak$/i,
];

export function isEphemeralEntry(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/');
  return EPHEMERAL_PATTERNS.some((re) => re.test(normalized));
}

function findRootMscxFromContainer(containerXml: string): string | undefined {
  try {
    const doc = new DOMParser().parseFromString(containerXml, 'application/xml');
    const rootfiles = doc.getElementsByTagName('rootfile');
    for (let i = 0; i < rootfiles.length; i++) {
      const fullPath = rootfiles[i].getAttribute('full-path');
      if (fullPath && fullPath.toLowerCase().endsWith('.mscx')) {
        return fullPath;
      }
    }
  } catch {
    // Fallback to filename scanning below.
  }
  return undefined;
}

/**
 * Unpacks either a compressed .mscz (ZIP) buffer or an uncompressed .mscx XML buffer
 * into a structured UnpackedScore with ephemeral UI/audio files separated out.
 */
export function unpackScore(data: Uint8Array, filenameHint = 'score.mscz'): UnpackedScore {
  // Detect plain XML (.mscx) vs ZIP (.mscz starts with PK\x03\x04)
  const isZip =
    data.length >= 4 &&
    data[0] === 0x50 &&
    data[1] === 0x4b &&
    data[2] === 0x03 &&
    data[3] === 0x04;

  if (!isZip) {
    const mscx = strFromU8(data);
    const scoreFilename = filenameHint.toLowerCase().endsWith('.mscx')
      ? filenameHint
      : filenameHint.replace(/\.mscz$/i, '.mscx');
    return {
      scoreFilename,
      mscx,
      auxiliaryFiles: {},
      ephemeralFiles: {},
    };
  }

  const entries = unzipSync(data);
  const entryKeys = Object.keys(entries);

  const containerEntry = entries['META-INF/container.xml'];
  const containerXml = containerEntry ? strFromU8(containerEntry) : undefined;

  let scoreFilename = containerXml ? findRootMscxFromContainer(containerXml) : undefined;
  if (!scoreFilename || !entries[scoreFilename]) {
    // Fallback: pick top-level .mscx (avoid Excerpts/*.mscx)
    scoreFilename =
      entryKeys.find((k) => !k.includes('/') && k.toLowerCase().endsWith('.mscx')) ??
      entryKeys.find((k) => k.toLowerCase().endsWith('.mscx'));
  }

  if (!scoreFilename || !entries[scoreFilename]) {
    throw new Error('Archive does not contain a primary .mscx score file.');
  }

  const mscx = strFromU8(entries[scoreFilename]);
  const auxiliaryFiles: Record<string, Uint8Array> = {};
  const ephemeralFiles: Record<string, Uint8Array> = {};

  for (const key of entryKeys) {
    if (key === scoreFilename || key === 'META-INF/container.xml' || key.endsWith('/')) {
      continue;
    }
    if (isEphemeralEntry(key)) {
      ephemeralFiles[key] = entries[key];
    } else {
      auxiliaryFiles[key] = entries[key];
    }
  }

  return {
    scoreFilename,
    mscx,
    containerXml,
    auxiliaryFiles,
    ephemeralFiles,
  };
}

/**
 * Generates a standard MuseScore 4 META-INF/container.xml pointing to the score .mscx.
 */
export function buildContainerXml(scoreFilename: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container>',
    '  <rootfiles>',
    `    <rootfile full-path="${scoreFilename}"/>`,
    '  </rootfiles>',
    '</container>',
    '',
  ].join('\n');
}

/**
 * Deterministically repacks an UnpackedScore into a valid .mscz ZIP archive.
 */
export function packMscz(
  unpacked: UnpackedScore,
  options: { includeEphemeral?: boolean } = {}
): Uint8Array {
  const includeEphemeral = options.includeEphemeral ?? true;
  const fixedDate = new Date('2025-01-01T00:00:00.000Z');

  const files: Record<string, Uint8Array> = {};
  const containerXml = unpacked.containerXml ?? buildContainerXml(unpacked.scoreFilename);

  files['META-INF/container.xml'] = strToU8(containerXml);
  files[unpacked.scoreFilename] = strToU8(unpacked.mscx);

  for (const [k, v] of Object.entries(unpacked.auxiliaryFiles)) {
    files[k] = v;
  }
  if (includeEphemeral) {
    for (const [k, v] of Object.entries(unpacked.ephemeralFiles)) {
      files[k] = v;
    }
  }

  // Sort keys for deterministic archive layout
  const sortedEntries: Record<string, [Uint8Array, { mtime: Date; level: 6 }]> = {};
  for (const key of Object.keys(files).sort()) {
    sortedEntries[key] = [files[key], { mtime: fixedDate, level: 6 }];
  }

  return zipSync(sortedEntries);
}
