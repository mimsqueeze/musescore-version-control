/**
 * Builds an authentic MuseScore Studio 4.70 Violin + Cello Duet (4 measures)
 * with realistic divergent branches (Alice vs Bob) for instant interactive demos:
 *
 * - Auto-merge #1: Alice edits Violin m.1 melody while Bob doesn't touch it
 * - Auto-merge #2: Bob edits Cello m.2 bassline while Alice doesn't touch it
 * - Auto-merge #3 (Voice-level!): Inside Violin m.4, Alice edits Voice 1 while Bob edits Voice 2
 * - Conflict #1: Both Alice and Bob rewrite Violin m.3 differently
 * - Conflict #2: Both Alice and Bob rewrite Cello m.4 differently
 * - Conflict #3: Both Alice and Bob rename the piece title differently
 */

interface NoteSpec {
  pitch: number;
  tpc: number;
  dur?: string;
}

function chord(notes: NoteSpec[], dur = 'quarter', dynamic?: string): string {
  const dynXml = dynamic ? `<Dynamic><subtype>${dynamic}</subtype></Dynamic>\n` : '';
  const notesXml = notes
    .map((n) => `          <Note><pitch>${n.pitch}</pitch><tpc>${n.tpc}</tpc></Note>`)
    .join('\n');
  return `${dynXml}          <Chord>
            <durationType>${dur}</durationType>
${notesXml}
          </Chord>`;
}

function single(pitch: number, tpc: number, dur = 'quarter', dynamic?: string): string {
  return chord([{ pitch, tpc }], dur, dynamic);
}

function buildDuetScore(opts: {
  title: string;
  composer: string;
  violinM1: string;
  violinM2: string;
  violinM3: string;
  violinM4V1: string;
  violinM4V2: string;
  celloM1: string;
  celloM2: string;
  celloM3: string;
  celloM4: string;
}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.70">
  <Score>
    <LayerTag id="0" tag="default"/>
    <currentLayer>0</currentLayer>
    <Division>480</Division>
    <Style>
      <enableVerticalSpread>1</enableVerticalSpread>
      <spatium>1.75</spatium>
    </Style>
    <metaTag name="composer">${opts.composer}</metaTag>
    <metaTag name="workTitle">${opts.title}</metaTag>
    <Part>
      <Staff id="1">
        <StaffType group="pitched">
          <name>stdNormal</name>
        </StaffType>
        <bracket type="0" span="2" col="0"/>
      </Staff>
      <trackName>Violin</trackName>
      <Instrument id="violin">
        <longName>Violin</longName>
        <shortName>Vln.</shortName>
        <trackName>Violin</trackName>
        <Channel><program value="40"/></Channel>
      </Instrument>
    </Part>
    <Part>
      <Staff id="2">
        <StaffType group="pitched">
          <name>stdNormal</name>
        </StaffType>
        <defaultClef>F</defaultClef>
      </Staff>
      <trackName>Violoncello</trackName>
      <Instrument id="violoncello">
        <longName>Violoncello</longName>
        <shortName>Vc.</shortName>
        <trackName>Violoncello</trackName>
        <Channel><program value="42"/></Channel>
      </Instrument>
    </Part>
    <Staff id="1">
      <VBox>
        <height>10</height>
        <Text><style>title</style><text>${opts.title}</text></Text>
        <Text><style>composer</style><text>${opts.composer}</text></Text>
      </VBox>
      <Measure>
        <voice>
          <KeySig><concertKey>0</concertKey></KeySig>
          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>
${opts.violinM1}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.violinM2}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.violinM3}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.violinM4V1}
        </voice>
        <voice>
${opts.violinM4V2}
        </voice>
      </Measure>
    </Staff>
    <Staff id="2">
      <Measure>
        <voice>
          <KeySig><concertKey>0</concertKey></KeySig>
          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>
${opts.celloM1}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.celloM2}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.celloM3}
        </voice>
      </Measure>
      <Measure>
        <voice>
${opts.celloM4}
        </voice>
      </Measure>
    </Staff>
  </Score>
</museScore>`;
}

export function createDemoScenario(): {
  baseMscx: string;
  oursMscx: string;
  theirsMscx: string;
  oursLabel: string;
  theirsLabel: string;
  scoreName: string;
} {
  // Base composition: simple C major duet
  const baseViolinM1 = [
    single(60, 14, 'quarter', 'mf'),
    single(64, 18),
    single(67, 15),
    single(64, 18),
  ].join('\n');
  const baseViolinM2 = [
    single(65, 13),
    single(69, 17),
    single(67, 15, 'half'),
  ].join('\n');
  const baseViolinM3 = [
    single(64, 18),
    single(62, 16),
    single(60, 14, 'half'),
  ].join('\n');
  const baseViolinM4V1 = [single(67, 15, 'half'), single(72, 14, 'half')].join('\n');
  const baseViolinM4V2 = [single(64, 18, 'half'), single(64, 18, 'half')].join('\n');

  const baseCelloM1 = [single(48, 14, 'half', 'mp'), single(55, 15, 'half')].join('\n');
  const baseCelloM2 = [single(53, 13, 'half'), single(55, 15, 'half')].join('\n');
  const baseCelloM3 = [single(52, 18, 'half'), single(50, 16, 'half')].join('\n');
  const baseCelloM4 = [single(48, 14, 'whole')].join('\n');

  const baseMscx = buildDuetScore({
    title: 'Autumn Duet (Draft)',
    composer: 'Alice & Bob',
    violinM1: baseViolinM1,
    violinM2: baseViolinM2,
    violinM3: baseViolinM3,
    violinM4V1: baseViolinM4V1,
    violinM4V2: baseViolinM4V2,
    celloM1: baseCelloM1,
    celloM2: baseCelloM2,
    celloM3: baseCelloM3,
    celloM4: baseCelloM4,
  });

  // Alice ("ours" / feat/violin-ornaments):
  // - Auto-merge: adds lively ascending arpeggio in Violin m.1
  // - Conflict: rewrites Violin m.3 with dramatic high leap (C5 -> B4 -> A4 -> G4)
  // - Voice auto-merge: raises Violin m.4 Voice 1 to B4 -> C5
  // - Conflict: adds walking cadence in Cello m.4
  // - Conflict: renames title to "Autumn Duet in C"
  const oursMscx = buildDuetScore({
    title: 'Autumn Duet in C',
    composer: 'Alice & Bob',
    violinM1: [
      single(60, 14, 'eighth', 'f'),
      single(64, 18, 'eighth'),
      single(67, 15, 'eighth'),
      single(72, 14, 'eighth'),
      single(71, 19, 'quarter'),
      single(67, 15, 'quarter'),
    ].join('\n'),
    violinM2: baseViolinM2,
    violinM3: [
      single(72, 14, 'quarter', 'f'),
      single(71, 19),
      single(69, 17),
      single(67, 15),
    ].join('\n'),
    violinM4V1: [single(71, 19, 'half'), single(72, 14, 'half')].join('\n'),
    violinM4V2: baseViolinM4V2,
    celloM1: baseCelloM1,
    celloM2: baseCelloM2,
    celloM3: baseCelloM3,
    celloM4: [
      single(43, 15, 'quarter'),
      single(47, 19, 'quarter'),
      single(48, 14, 'half'),
    ].join('\n'),
  });

  // Bob ("theirs" / feat/cello-counterpoint):
  // - Auto-merge: writes expressive moving cello bassline in Cello m.2
  // - Conflict: rewrites Violin m.3 with lyrical syncopated phrase (E4 -> G4 -> F4 -> D4)
  // - Voice auto-merge: adjusts Violin m.4 Voice 2 harmony to F4 -> E4
  // - Conflict: finishes Cello m.4 with a resonant C2-G2 double stop
  // - Conflict: renames title to "Nocturne for Violin & Cello"
  const theirsMscx = buildDuetScore({
    title: 'Nocturne for Violin & Cello',
    composer: 'Alice & Bob',
    violinM1: baseViolinM1,
    violinM2: baseViolinM2,
    violinM3: [
      single(64, 18, 'quarter', 'p'),
      single(67, 15),
      single(65, 13),
      single(62, 16),
    ].join('\n'),
    violinM4V1: baseViolinM4V1,
    violinM4V2: [single(65, 13, 'half'), single(64, 18, 'half')].join('\n'),
    celloM1: baseCelloM1,
    celloM2: [
      single(53, 13, 'quarter', 'mf'),
      single(52, 18),
      single(50, 16),
      single(55, 15),
    ].join('\n'),
    celloM3: baseCelloM3,
    celloM4: [
      chord(
        [
          { pitch: 36, tpc: 14 },
          { pitch: 43, tpc: 15 },
        ],
        'whole',
        'ff'
      ),
    ].join('\n'),
  });

  return {
    baseMscx,
    oursMscx,
    theirsMscx,
    oursLabel: 'main (Alice)',
    theirsLabel: 'feat/cello-counterpoint (Bob)',
    scoreName: 'autumn-duet.mscz',
  };
}
