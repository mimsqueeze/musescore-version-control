import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  buildMeasureExcerpt,
  diffScores,
  formatXml,
  mergeScores,
  packMscz,
  unpackScore,
} from './index.js';

function makeScore({
  title = 'Duet in C',
  violinMeasures,
  celloMeasures,
}: {
  title?: string;
  violinMeasures: string[];
  celloMeasures: string[];
}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.70">
  <Score>
    <Division>480</Division>
    <metaTag name="workTitle">${title}</metaTag>
    <metaTag name="composer">Test Composer</metaTag>
    <Part>
      <Staff id="1">
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
      </Staff>
      <trackName>Violin</trackName>
      <Instrument>
        <longName>Violin</longName>
        <shortName>Vln.</shortName>
        <Channel><program value="40"/></Channel>
      </Instrument>
    </Part>
    <Part>
      <Staff id="2">
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
        <defaultClef>F</defaultClef>
      </Staff>
      <trackName>Violoncello</trackName>
      <Instrument>
        <longName>Violoncello</longName>
        <shortName>Vc.</shortName>
        <Channel><program value="42"/></Channel>
      </Instrument>
    </Part>
    <Staff id="1">
      ${violinMeasures.join('\n      ')}
    </Staff>
    <Staff id="2">
      ${celloMeasures.join('\n      ')}
    </Staff>
  </Score>
</museScore>`;
}

const quarterNote = (pitch: number, tpc: number, eid = '') =>
  `<Chord>${eid ? `<eid>${eid}</eid>` : ''}<durationType>quarter</durationType><Note><pitch>${pitch}</pitch><tpc>${tpc}</tpc></Note></Chord>`;

const measure = (content: string, timeSig = false) => `<Measure>
  <voice>
    ${timeSig ? '<TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>' : ''}
    ${content}
  </voice>
</Measure>`;

const wholeRest = `<Rest><durationType>measure</durationType><duration>4/4</duration></Rest>`;

describe('musescore-vcs core', () => {
  it('unpacks .mscz, separates ephemeral UI files, and repacks deterministically', () => {
    const rawMscx = makeScore({
      violinMeasures: [measure(wholeRest, true)],
      celloMeasures: [measure(wholeRest, true)],
    });

    const fakeMscz = zipSync({
      'META-INF/container.xml': strToU8(
        '<?xml version="1.0"?><container><rootfiles><rootfile full-path="duet.mscx"/></rootfiles></container>'
      ),
      'duet.mscx': strToU8(rawMscx),
      'audiosettings.json': strToU8('{"volume": 0.8}'),
      'viewsettings.json': strToU8('{"zoom": 1.2}'),
      'Thumbnails/thumbnail.png': new Uint8Array([1, 2, 3]),
      'score_style.mss': strToU8('<museScore version="4.70"><Style/></museScore>'),
    });

    const unpacked = unpackScore(fakeMscz);
    expect(unpacked.scoreFilename).toBe('duet.mscx');
    expect(Object.keys(unpacked.ephemeralFiles).sort()).toEqual([
      'Thumbnails/thumbnail.png',
      'audiosettings.json',
      'viewsettings.json',
    ]);
    expect(Object.keys(unpacked.auxiliaryFiles)).toEqual(['score_style.mss']);

    const pack1 = packMscz(unpacked, { includeEphemeral: false });
    const pack2 = packMscz(unpacked, { includeEphemeral: false });
    expect(Buffer.from(pack1).equals(Buffer.from(pack2))).toBe(true);
  });

  it('ignores volatile <eid> churn when computing semantic diffs', () => {
    const base = makeScore({
      violinMeasures: [measure(quarterNote(60, 14, 'eid-1'), true)],
      celloMeasures: [measure(wholeRest, true)],
    });
    const sameNotesDifferentEid = makeScore({
      violinMeasures: [measure(quarterNote(60, 14, 'eid-999'), true)],
      celloMeasures: [measure(wholeRest, true)],
    });

    const diff = diffScores(base, sameNotesDifferentEid);
    expect(diff.measureChanges).toHaveLength(0);
    expect(diff.metadataChanges).toHaveLength(0);
  });

  it('cleanly auto-merges non-overlapping edits across different staves and measures', () => {
    const base = makeScore({
      violinMeasures: [measure(wholeRest, true), measure(wholeRest)],
      celloMeasures: [measure(wholeRest, true), measure(wholeRest)],
    });

    // Alice edits Violin m.1
    const ours = makeScore({
      violinMeasures: [
        measure(
          quarterNote(60, 14) + quarterNote(64, 18) + quarterNote(67, 15) + quarterNote(72, 14),
          true
        ),
        measure(wholeRest),
      ],
      celloMeasures: [measure(wholeRest, true), measure(wholeRest)],
    });

    // Bob edits Cello m.2
    const theirs = makeScore({
      violinMeasures: [measure(wholeRest, true), measure(wholeRest)],
      celloMeasures: [
        measure(wholeRest, true),
        measure(
          quarterNote(48, 14) + quarterNote(55, 15) + quarterNote(52, 18) + quarterNote(48, 14)
        ),
      ],
    });

    const result = mergeScores(base, ours, theirs);
    expect(result.status).toBe('clean');
    expect(result.conflicts).toHaveLength(0);
    expect(result.autoMerged).toHaveLength(2);
    expect(result.mergedMscx).toContain('<pitch>72</pitch>');
    expect(result.mergedMscx).toContain('<pitch>48</pitch>');
  });

  it('auto-merges disjoint voices within the same measure', () => {
    const multiVoiceMeasure = (v1: string, v2: string) =>
      `<Measure><voice>${v1}</voice><voice>${v2}</voice></Measure>`;

    const base = makeScore({
      violinMeasures: [multiVoiceMeasure(quarterNote(60, 14), quarterNote(55, 15))],
      celloMeasures: [measure(wholeRest)],
    });
    const ours = makeScore({
      violinMeasures: [multiVoiceMeasure(quarterNote(64, 18), quarterNote(55, 15))],
      celloMeasures: [measure(wholeRest)],
    });
    const theirs = makeScore({
      violinMeasures: [multiVoiceMeasure(quarterNote(60, 14), quarterNote(52, 18))],
      celloMeasures: [measure(wholeRest)],
    });

    const result = mergeScores(base, ours, theirs);
    expect(result.status).toBe('clean');
    expect(result.conflicts).toHaveLength(0);
    expect(result.autoMerged.some((a) => a.kind === 'voice')).toBe(true);
    expect(result.mergedMscx).toContain('<pitch>64</pitch>');
    expect(result.mergedMscx).toContain('<pitch>52</pitch>');
  });

  it('detects overlapping measure conflicts and applies resolutions cleanly', () => {
    const base = makeScore({
      title: 'Original Title',
      violinMeasures: [measure(quarterNote(60, 14), true)],
      celloMeasures: [measure(wholeRest, true)],
    });
    const ours = makeScore({
      title: 'Alice Version',
      violinMeasures: [measure(quarterNote(62, 16), true)],
      celloMeasures: [measure(wholeRest, true)],
    });
    const theirs = makeScore({
      title: 'Bob Version',
      violinMeasures: [measure(quarterNote(65, 13), true)],
      celloMeasures: [measure(wholeRest, true)],
    });

    const unresolved = mergeScores(base, ours, theirs);
    expect(unresolved.status).toBe('conflicts');
    expect(unresolved.conflicts.map((c) => c.id)).toEqual([
      'metadata:workTitle',
      'staff-1:m-1',
    ]);

    const resolved = mergeScores(base, ours, theirs, {
      'metadata:workTitle': 'ours',
      'staff-1:m-1': 'theirs',
    });
    expect(resolved.status).toBe('clean');
    expect(resolved.mergedMscx).toContain('>Alice Version</metaTag>');
    expect(resolved.mergedMscx).toContain('<pitch>65</pitch>');
  });

  it('builds a valid isolated measure excerpt carrying forward key/time signatures', () => {
    const score = makeScore({
      violinMeasures: [
        measure(
          '<KeySig><concertKey>2</concertKey></KeySig>' + quarterNote(62, 16),
          true
        ),
        measure(quarterNote(66, 20)),
        measure(quarterNote(69, 17)),
      ],
      celloMeasures: [measure(wholeRest, true), measure(wholeRest), measure(wholeRest)],
    });

    const excerpt = buildMeasureExcerpt(score, {
      staffId: '1',
      startMeasure: 1,
      endMeasure: 2,
    });

    expect(excerpt).toContain('<concertKey>2</concertKey>');
    expect(excerpt).toContain('<sigN>4</sigN>');
    expect(excerpt).toContain('<noOffset>1</noOffset>');
    expect(excerpt).toContain('<pitch>66</pitch>');
    expect(excerpt).not.toContain('Violoncello');
    expect(formatXml(excerpt)).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  });

  it('3-way merges engraved <VBox> header text and keeps <metaTag> synced', () => {
    const withVBox = (title: string, composer: string) => `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.70">
  <Score>
    <Division>480</Division>
    <metaTag name="workTitle">${title}</metaTag>
    <metaTag name="composer">${composer}</metaTag>
    <Part><Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff><trackName>Violin</trackName></Part>
    <Staff id="1">
      <VBox>
        <height>10</height>
        <Text><style>title</style><text>${title}</text></Text>
        <Text><style>composer</style><text>${composer}</text></Text>
      </VBox>
      ${measure(wholeRest, true)}
    </Staff>
  </Score>
</museScore>`;

    const base = withVBox('Draft', 'Unknown');
    const ours = withVBox('Alice Title', 'Alice & Bob');
    const theirs = withVBox('Bob Title', 'Unknown');

    // Composer auto-merges from ours; Title conflicts once as text:title
    const unresolved = mergeScores(base, ours, theirs);
    expect(unresolved.status).toBe('conflicts');
    expect(unresolved.conflicts.map((c) => c.id)).toEqual(['text:title']);
    expect(unresolved.autoMerged.some((a) => a.id === 'text:composer')).toBe(true);

    // Resolving text:title -> theirs updates BOTH engraved <VBox><Text> and <metaTag name="workTitle">
    const resolved = mergeScores(base, ours, theirs, { 'text:title': 'theirs' });
    expect(resolved.status).toBe('clean');
    expect(resolved.mergedMscx).toContain('<text>Bob Title</text>');
    expect(resolved.mergedMscx).toContain('<metaTag name="workTitle">Bob Title</metaTag>');
    expect(resolved.mergedMscx).toContain('<text>Alice &amp; Bob</text>');
  });
});
