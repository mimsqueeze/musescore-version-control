/**
 * Builds an authentic MuseScore Studio 4.70 Violin + Cello Duet (8 measures, 2 systems)
 * with realistic divergent branches (Alice vs Bob) so users can experience full-score
 * musical context (±1 / ±2 / ±4 measures) and clickable conflict highlights directly
 * on the engraved sheet music:
 *
 * - Auto-merge #1: Alice ornaments Violin m.1 while Bob doesn't touch it
 * - Auto-merge #2: Bob enriches Cello m.2 bassline while Alice doesn't touch it
 * - Conflict #1: Both Alice and Bob rewrite Violin m.4 differently (mid-phrase turnaround!)
 * - Auto-merge #3 (Voice-level!): Inside Violin m.6, Alice edits Voice 1 while Bob edits Voice 2
 * - Conflict #2: Both Alice and Bob rewrite Cello m.7 differently (approaching final cadence)
 * - Conflict #3: Both Alice and Bob rename the piece title differently
 */

interface NoteSpec {
  pitch: number;
  tpc: number;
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

function wrapMeasure(
  voices: string[],
  opts: { first?: boolean; lineBreak?: boolean } = {}
): string {
  const breakXml = opts.lineBreak
    ? `      <LayoutBreak><subtype>line</subtype></LayoutBreak>\n`
    : '';
  const voicesXml = voices
    .map((v, idx) => {
      const header =
        opts.first && idx === 0
          ? `          <KeySig><concertKey>0</concertKey></KeySig>\n          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>\n`
          : '';
      return `        <voice>\n${header}${v}\n        </voice>`;
    })
    .join('\n');
  return `      <Measure>\n${breakXml}${voicesXml}\n      </Measure>`;
}

function buildDuetScore(opts: {
  title: string;
  composer: string;
  violinMeasures: string[];
  celloMeasures: string[];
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
      <musicalSymbolFont>Leland</musicalSymbolFont>
      <musicalTextFont>Leland Text</musicalTextFont>
      <defaultFontFace>Beaufort for LOL Medium</defaultFontFace>
      <titleFontFace>Beaufort for LOL Heavy</titleFontFace>
      <titleFontSize>22</titleFontSize>
      <subTitleFontFace>Beaufort for LOL Medium</subTitleFontFace>
      <composerFontFace>Beaufort for LOL Medium</composerFontFace>
      <lyricistFontFace>Beaufort for LOL Medium</lyricistFontFace>
      <longInstrumentFontFace>Beaufort for LOL Medium</longInstrumentFontFace>
      <shortInstrumentFontFace>Beaufort for LOL Medium</shortInstrumentFontFace>
      <measureNumberFontFace>Beaufort for LOL Medium</measureNumberFontFace>
      <dynamicsFontFace>Beaufort for LOL Medium</dynamicsFontFace>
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
${opts.violinMeasures.join('\n')}
    </Staff>
    <Staff id="2">
${opts.celloMeasures.join('\n')}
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
  // Base 8-measure duet (2 systems of 4 measures)
  const baseV = [
    [single(60, 14, 'quarter', 'mf'), single(64, 18), single(67, 15), single(64, 18)].join('\n'),
    [single(65, 13), single(69, 17), single(67, 15, 'half')].join('\n'),
    [single(64, 18), single(65, 13), single(67, 15), single(69, 17)].join('\n'),
    [single(67, 15, 'half'), single(62, 16, 'half')].join('\n'),
    [single(64, 18), single(67, 15), single(72, 14, 'half')].join('\n'),
    // m.6 has two voices
    [single(69, 17, 'half'), single(67, 15, 'half')].join('\n'),
    [single(65, 13), single(64, 18), single(62, 16, 'half')].join('\n'),
    [single(60, 14, 'whole')].join('\n'),
  ];
  const baseVM6V2 = [single(65, 13, 'half'), single(64, 18, 'half')].join('\n');

  const baseC = [
    [single(48, 14, 'half', 'mp'), single(55, 15, 'half')].join('\n'),
    [single(53, 13, 'half'), single(55, 15, 'half')].join('\n'),
    [single(52, 18, 'half'), single(53, 13, 'half')].join('\n'),
    [single(55, 15, 'half'), single(43, 15, 'half')].join('\n'),
    [single(48, 14, 'half'), single(52, 18, 'half')].join('\n'),
    [single(53, 13, 'half'), single(52, 18, 'half')].join('\n'),
    [single(50, 16, 'half'), single(43, 15, 'half')].join('\n'),
    [single(48, 14, 'whole')].join('\n'),
  ];

  const makeViolinList = (v: string[], m6v2: string) => [
    wrapMeasure([v[0]], { first: true }),
    wrapMeasure([v[1]]),
    wrapMeasure([v[2]]),
    wrapMeasure([v[3]], { lineBreak: true }),
    wrapMeasure([v[4]]),
    wrapMeasure([v[5], m6v2]),
    wrapMeasure([v[6]]),
    wrapMeasure([v[7]]),
  ];

  const makeCelloList = (c: string[]) => [
    wrapMeasure([c[0]], { first: true }),
    wrapMeasure([c[1]]),
    wrapMeasure([c[2]]),
    wrapMeasure([c[3]]),
    wrapMeasure([c[4]]),
    wrapMeasure([c[5]]),
    wrapMeasure([c[6]]),
    wrapMeasure([c[7]]),
  ];

  const baseMscx = buildDuetScore({
    title: 'Autumn Duet (Draft)',
    composer: 'Alice & Bob',
    violinMeasures: makeViolinList(baseV, baseVM6V2),
    celloMeasures: makeCelloList(baseC),
  });

  // Alice ("ours"):
  // - Auto-merge: lively ascending arpeggio in Violin m.1
  // - Conflict: dramatic high cadence in Violin m.4 (C5 -> B4 -> A4 -> G4)
  // - Voice auto-merge: raises Violin m.6 Voice 1 to B4 -> C5
  // - Conflict: walking bassline in Cello m.7
  // - Conflict: renames title to "Autumn Duet in C"
  const oursV = [...baseV];
  oursV[0] = [
    single(60, 14, 'eighth', 'f'),
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(72, 14, 'eighth'),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter'),
  ].join('\n');
  oursV[3] = [
    single(72, 14, 'quarter', 'f'),
    single(71, 19),
    single(69, 17),
    single(67, 15),
  ].join('\n');
  oursV[5] = [single(71, 19, 'half'), single(72, 14, 'half')].join('\n');

  const oursC = [...baseC];
  oursC[6] = [
    single(50, 16, 'quarter'),
    single(48, 14, 'quarter'),
    single(47, 19, 'quarter'),
    single(43, 15, 'quarter'),
  ].join('\n');

  const oursMscx = buildDuetScore({
    title: 'Autumn Duet in C',
    composer: 'Alice & Bob',
    violinMeasures: makeViolinList(oursV, baseVM6V2),
    celloMeasures: makeCelloList(oursC),
  });

  // Bob ("theirs"):
  // - Auto-merge: expressive moving bassline in Cello m.2
  // - Conflict: lyrical gentle phrase in Violin m.4 (G4 -> F4 -> E4 -> D4)
  // - Voice auto-merge: adjusts Violin m.6 Voice 2 harmony to F4 -> E4
  // - Conflict: resonant low G2-D3 fifth + dominant cadence in Cello m.7
  // - Conflict: renames title to "Nocturne for Violin & Cello"
  const theirsV = [...baseV];
  theirsV[3] = [
    single(67, 15, 'quarter', 'p'),
    single(65, 13),
    single(64, 18),
    single(62, 16),
  ].join('\n');
  const theirsVM6V2 = [single(64, 18, 'half'), single(60, 14, 'half')].join('\n');

  const theirsC = [...baseC];
  theirsC[1] = [
    single(53, 13, 'quarter', 'mf'),
    single(52, 18),
    single(50, 16),
    single(55, 15),
  ].join('\n');
  theirsC[6] = [
    chord(
      [
        { pitch: 43, tpc: 15 },
        { pitch: 50, tpc: 16 },
      ],
      'half',
      'ff'
    ),
    chord(
      [
        { pitch: 43, tpc: 15 },
        { pitch: 47, tpc: 19 },
      ],
      'half'
    ),
  ].join('\n');

  const theirsMscx = buildDuetScore({
    title: 'Nocturne for Violin & Cello',
    composer: 'Alice & Bob',
    violinMeasures: makeViolinList(theirsV, theirsVM6V2),
    celloMeasures: makeCelloList(theirsC),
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
