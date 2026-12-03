import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  buildMeasureExcerpt,
  diffScores,
  enumerateCrossStaffExtraCombos,
  formatXml,
  getColumnConflicts,
  mergeBranches,
  mergeScores,
  packMscz,
  resolveColumnSource,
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

  it('ignores volatile <eid> churn when computing semantic diffs and merges', () => {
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

    const merge = mergeScores(base, sameNotesDifferentEid, base);
    expect(merge.status).toBe('clean');
    expect(merge.conflicts).toHaveLength(0);
  });

  it('surfaces non-overlapping edits for manual review instead of auto-merging', () => {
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

    const pending = mergeScores(base, ours, theirs);
    expect(pending.status).toBe('pending-review');
    expect(pending.conflicts.map((c) => ({ id: c.id, type: c.changeType }))).toEqual([
      { id: 'staff-1:m-1', type: 'ours-only' },
      { id: 'staff-2:m-2', type: 'theirs-only' },
    ]);
    // Before manual approval, mergedMscx stays at Base
    expect(pending.mergedMscx).not.toContain('<pitch>72</pitch>');
    expect(pending.mergedMscx).not.toContain('<pitch>48</pitch>');

    // Manually accept Alice's Violin m.1 and reject Bob's Cello m.2 (keep Base)
    const reviewed = mergeScores(base, ours, theirs, {
      'staff-1:m-1': 'ours',
      'staff-2:m-2': 'base',
    });
    expect(reviewed.status).toBe('clean');
    expect(reviewed.mergedMscx).toContain('<pitch>72</pitch>');
    expect(reviewed.mergedMscx).not.toContain('<pitch>48</pitch>');
  });

  it('supports 3-way choice (base, ours, theirs) when both branches edit the same measure', () => {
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
    expect(unresolved.status).toBe('pending-review');
    expect(unresolved.conflicts.map((c) => ({ id: c.id, type: c.changeType }))).toEqual([
      { id: 'metadata:workTitle', type: 'conflict' },
      { id: 'staff-1:m-1', type: 'conflict' },
    ]);

    const choseBase = mergeScores(base, ours, theirs, {
      'metadata:workTitle': 'base',
      'staff-1:m-1': 'base',
    });
    expect(choseBase.status).toBe('clean');
    expect(choseBase.mergedMscx).toContain('<pitch>60</pitch>');
    expect(choseBase.mergedMscx).toContain('>Original Title</metaTag>');

    const choseMixed = mergeScores(base, ours, theirs, {
      'metadata:workTitle': 'ours',
      'staff-1:m-1': 'theirs',
    });
    expect(choseMixed.status).toBe('clean');
    expect(choseMixed.mergedMscx).toContain('>Alice Version</metaTag>');
    expect(choseMixed.mergedMscx).toContain('<pitch>65</pitch>');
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

  it('manually merges engraved <VBox> header text and keeps <metaTag> synced', () => {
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

    // Both Title (3-way conflict) and Composer (ours-only) require manual review
    const pending = mergeScores(base, ours, theirs);
    expect(pending.status).toBe('pending-review');
    expect(pending.conflicts.map((c) => ({ id: c.id, type: c.changeType }))).toEqual([
      { id: 'text:title', type: 'conflict' },
      { id: 'text:composer', type: 'ours-only' },
    ]);

    const resolved = mergeScores(base, ours, theirs, {
      'text:title': 'theirs',
      'text:composer': 'ours',
    });
    expect(resolved.status).toBe('clean');
    expect(resolved.mergedMscx).toContain('<text>Bob Title</text>');
    expect(resolved.mergedMscx).toContain('<metaTag name="workTitle">Bob Title</metaTag>');
    expect(resolved.mergedMscx).toContain('<text>Alice &amp; Bob</text>');
  });

  it('coalesces contiguous changed measures into a single musical phrase conflict', () => {
    const base = makeScore({
      violinMeasures: [
        measure(quarterNote(60, 14), true),
        measure(quarterNote(62, 16)),
        measure(quarterNote(64, 18)),
        measure(quarterNote(65, 13)),
      ],
      celloMeasures: [
        measure(wholeRest, true),
        measure(wholeRest),
        measure(wholeRest),
        measure(wholeRest),
      ],
    });
    const ours = makeScore({
      violinMeasures: [
        measure(quarterNote(60, 14), true),
        measure(quarterNote(67, 15)),
        measure(quarterNote(69, 17)),
        measure(quarterNote(72, 14)),
      ],
      celloMeasures: [
        measure(wholeRest, true),
        measure(wholeRest),
        measure(wholeRest),
        measure(wholeRest),
      ],
    });
    const theirs = makeScore({
      violinMeasures: [
        measure(quarterNote(60, 14), true),
        measure(quarterNote(65, 13)),
        measure(quarterNote(60, 14)),
        measure(quarterNote(62, 16)),
      ],
      celloMeasures: [
        measure(wholeRest, true),
        measure(wholeRest),
        measure(wholeRest),
        measure(wholeRest),
      ],
    });

    const pending = mergeScores(base, ours, theirs);
    expect(pending.conflicts).toHaveLength(1);
    expect(pending.conflicts[0].id).toBe('staff-1:m-2-4');
    expect(pending.conflicts[0].measureNumber).toBe(2);
    expect(pending.conflicts[0].endMeasureNumber).toBe(4);

    const resolved = mergeScores(base, ours, theirs, { 'staff-1:m-2-4': 'ours' });
    expect(resolved.status).toBe('clean');
    expect(resolved.mergedMscx).toContain('<pitch>67</pitch>');
    expect(resolved.mergedMscx).toContain('<pitch>72</pitch>');
  });

  it('enumerates minimal cross-staff overlap combos for 0ms horizontal column stitching', () => {
    const base = makeScore({
      violinMeasures: [measure(quarterNote(60, 14), true), measure(quarterNote(60, 14))],
      celloMeasures: [measure(wholeRest, true), measure(wholeRest)],
    });
    const ours = makeScore({
      violinMeasures: [measure(quarterNote(62, 16), true), measure(quarterNote(64, 18))],
      celloMeasures: [measure(wholeRest, true), measure(quarterNote(48, 14))],
    });
    const theirs = makeScore({
      violinMeasures: [measure(quarterNote(65, 13), true), measure(quarterNote(67, 15))],
      celloMeasures: [measure(wholeRest, true), measure(wholeRest)],
    });

    const merged = mergeScores(base, ours, theirs);
    // Measure 0 only has staff-1 (no overlap); Measure 1 has staff-1 (3-way) + staff-2 (ours-only)
    const extras = enumerateCrossStaffExtraCombos(merged.conflicts, 2);
    expect(extras).toHaveLength(3);

    const col1 = getColumnConflicts(merged.conflicts, 1);
    expect(resolveColumnSource(col1, { 'staff-1:m-1-2': 'base', 'staff-2:m-2': 'base' }).source).toBe('base');
    expect(resolveColumnSource(col1, { 'staff-1:m-1-2': 'ours', 'staff-2:m-2': 'ours' }).source).toBe('ours');
    expect(resolveColumnSource(col1, { 'staff-1:m-1-2': 'theirs', 'staff-2:m-2': 'base' }).source).toBe('theirs');
    expect(resolveColumnSource(col1, { 'staff-1:m-1-2': 'theirs', 'staff-2:m-2': 'ours' }).source).toBe('extra');
  });

  it('orders measure conflicts chronologically by starting measure (staff order as tie-breaker)', () => {
    const base = makeScore({
      violinMeasures: [
        measure(quarterNote(60, 14), true),
        measure(quarterNote(60, 14)),
        measure(quarterNote(60, 14)),
      ],
      celloMeasures: [
        measure(wholeRest, true),
        measure(wholeRest),
        measure(wholeRest),
      ],
    });
    const ours = makeScore({
      violinMeasures: [
        measure(quarterNote(60, 14), true),
        measure(quarterNote(60, 14)),
        measure(quarterNote(67, 15)), // staff-1 m.3
      ],
      celloMeasures: [
        measure(quarterNote(48, 14), true), // staff-2 m.1 (earlier measure than staff-1 m.3!)
        measure(wholeRest),
        measure(quarterNote(50, 16)), // staff-2 m.3 (tie with staff-1 m.3 -> staff-1 first)
      ],
    });

    const merged = mergeScores(base, ours, base);
    expect(merged.conflicts.map((c) => c.id)).toEqual([
      'staff-2:m-1',
      'staff-1:m-3',
      'staff-2:m-3',
    ]);
  });

  it('merges a single branch against main (2 options) and N branches (N+1 options)', () => {
    const mk = (pitch: number, tpc: number, title = 'T') =>
      makeScore({
        title,
        violinMeasures: [measure(quarterNote(pitch, tpc), true)],
        celloMeasures: [measure(wholeRest, true)],
      });
    const base = mk(60, 14);
    const alice = mk(62, 16);
    const bob = mk(65, 13);
    const charlie = mk(67, 15);
    const aliceTwin = mk(62, 16);

    const one = mergeBranches(base, [{ id: 'branch:work/alice', label: 'Alice', mscx: alice }]);
    expect(one.conflicts).toHaveLength(1);
    expect(one.conflicts[0].options.map((o) => o.id)).toEqual(['branch:work/alice', 'base']);

    const three = mergeBranches(base, [
      { id: 'a', label: 'Alice', mscx: alice },
      { id: 'b', label: 'Bob', mscx: bob },
      { id: 'c', label: 'Charlie', mscx: charlie },
    ]);
    expect(three.conflicts).toHaveLength(1);
    expect(three.conflicts[0].options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'base']);
    expect(three.conflicts[0].changeType).toBe('conflict');

    const merged = mergeBranches(
      base,
      [
        { id: 'a', label: 'Alice', mscx: alice },
        { id: 'b', label: 'Bob', mscx: bob },
        { id: 'c', label: 'Charlie', mscx: charlie },
      ],
      { 'staff-1:m-1': 'c' }
    );
    expect(merged.status).toBe('clean');
    expect(merged.mergedMscx).toContain('<pitch>67</pitch>');

    const dedup = mergeBranches(base, [
      { id: 'a', label: 'Alice', mscx: alice },
      { id: 'b', label: 'Bob', mscx: bob },
      { id: 'a2', label: 'Alice 2', mscx: aliceTwin },
    ]);
    expect(dedup.conflicts[0].options.map((o) => o.id)).toEqual(['a', 'b', 'base']);
    expect(dedup.conflicts[0].options[0].proposedBy).toEqual(['a', 'a2']);
  });

  it('resolves horizontal column sources across N branches', () => {
    const mk = (v1: string, c: string) =>
      makeScore({
        violinMeasures: [measure(v1, true)],
        celloMeasures: [measure(c, true)],
      });
    const base = mk(quarterNote(60, 14), wholeRest);
    const a = mk(quarterNote(62, 16), quarterNote(48, 14));
    const b = mk(quarterNote(65, 13), wholeRest);
    const c = mk(quarterNote(60, 14), quarterNote(50, 16));
    const res = mergeBranches(base, [
      { id: 'a', label: 'A', mscx: a },
      { id: 'b', label: 'B', mscx: b },
      { id: 'c', label: 'C', mscx: c },
    ]);
    const col = getColumnConflicts(res.conflicts, 0);
    expect(col).toHaveLength(2);
    const ids = col.map((x) => x.id);
    const [v, cl] = ids;
    expect(resolveColumnSource(col, { [v]: 'b', [cl]: 'base' }, ['a', 'b', 'c']).source).toBe('b');
    expect(resolveColumnSource(col, { [v]: 'a', [cl]: 'a' }, ['a', 'b', 'c']).source).toBe('a');
    expect(resolveColumnSource(col, { [v]: 'b', [cl]: 'c' }, ['a', 'b', 'c']).source).toBe('extra');
    expect(enumerateCrossStaffExtraCombos(res.conflicts, 1).length).toBeGreaterThan(0);
  });
});
