/**
 * Builds an authentic MuseScore Studio 4.70 String Quartet (Violin I, Violin II, Viola,
 * Violoncello — 24 measures, 6 systems) styled with Beaufort for LOL + Leland symbols,
 * showcasing multi-instrument phrase-level review and 3-way manual merging:
 *
 * - Score Title (3-way conflict): Draft vs. Alice vs. Bob
 * - Violin I mm. 1–4 (Alice only, 4-bar phrase): ornamented opening melody
 * - Viola mm. 5–8 (Bob only, 4-bar phrase): expressive inner alto-clef counter-melody
 * - Violin I mm. 9–16 (3-way conflict, 8-bar phrase): dramatic high register vs. tender lyric line
 * - Violin II mm. 13–16 (Alice only, 4-bar phrase): flowing eighth-note harmonic accompaniment
 * - Violoncello mm. 23–24 (3-way conflict, 2-bar final cadence): walking bass vs. resonant fifth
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

function bar(...items: string[]): string {
  return items.join('\n');
}

function wrapMeasure(
  voiceContent: string,
  opts: { first?: boolean; lineBreak?: boolean } = {}
): string {
  const breakXml = opts.lineBreak
    ? `      <LayoutBreak><subtype>line</subtype></LayoutBreak>\n`
    : '';
  const header = opts.first
    ? `          <KeySig><concertKey>0</concertKey></KeySig>\n          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>\n`
    : '';
  return `      <Measure>\n${breakXml}        <voice>\n${header}${voiceContent}\n        </voice>\n      </Measure>`;
}

function buildQuartetScore(opts: {
  title: string;
  composer: string;
  violin1Bars: string[];
  violin2Bars: string[];
  violaBars: string[];
  celloBars: string[];
}): string {
  const wrapStaff = (bars: string[], withBreaks: boolean) =>
    bars
      .map((content, idx) =>
        wrapMeasure(content, {
          first: idx === 0,
          lineBreak: withBreaks && (idx + 1) % 4 === 0 && idx < bars.length - 1,
        })
      )
      .join('\n');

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
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
        <bracket type="0" span="4" col="0"/>
      </Staff>
      <trackName>Violin I</trackName>
      <Instrument id="violin">
        <longName>Violin I</longName>
        <shortName>Vln. I</shortName>
        <trackName>Violin I</trackName>
        <Channel><program value="40"/></Channel>
      </Instrument>
    </Part>
    <Part>
      <Staff id="2">
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
      </Staff>
      <trackName>Violin II</trackName>
      <Instrument id="violin">
        <longName>Violin II</longName>
        <shortName>Vln. II</shortName>
        <trackName>Violin II</trackName>
        <Channel><program value="40"/></Channel>
      </Instrument>
    </Part>
    <Part>
      <Staff id="3">
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
        <defaultClef>C3</defaultClef>
      </Staff>
      <trackName>Viola</trackName>
      <Instrument id="viola">
        <longName>Viola</longName>
        <shortName>Vla.</shortName>
        <trackName>Viola</trackName>
        <Channel><program value="41"/></Channel>
      </Instrument>
    </Part>
    <Part>
      <Staff id="4">
        <StaffType group="pitched"><name>stdNormal</name></StaffType>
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
${wrapStaff(opts.violin1Bars, true)}
    </Staff>
    <Staff id="2">
${wrapStaff(opts.violin2Bars, false)}
    </Staff>
    <Staff id="3">
${wrapStaff(opts.violaBars, false)}
    </Staff>
    <Staff id="4">
${wrapStaff(opts.celloBars, false)}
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
  // Base 24-measure String Quartet in C major
  const baseV1: string[] = [
    // mm. 1–4: Exposition
    bar(single(60, 14, 'quarter', 'mf'), single(64, 18), single(67, 15), single(64, 18)),
    bar(single(65, 13), single(69, 17), single(67, 15, 'half')),
    bar(single(64, 18), single(65, 13), single(67, 15), single(69, 17)),
    bar(single(67, 15, 'half'), single(62, 16, 'half')),
    // mm. 5–8: Answering phrase
    bar(single(64, 18), single(67, 15), single(72, 14, 'half')),
    bar(single(71, 19), single(69, 17), single(67, 15, 'half')),
    bar(single(65, 13), single(64, 18), single(62, 16), single(64, 18)),
    bar(single(60, 14, 'whole')),
    // mm. 9–16: Central 8-bar development (Base draft)
    bar(single(69, 17, 'half', 'mp'), single(67, 15, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16), single(64, 18), single(65, 13), single(67, 15)),
    bar(single(64, 18, 'whole')),
    bar(single(69, 17, 'half'), single(72, 14, 'half')),
    bar(single(71, 19, 'half'), single(69, 17, 'half')),
    bar(single(67, 15), single(65, 13), single(64, 18), single(62, 16)),
    bar(single(67, 15, 'whole')),
    // mm. 17–20: Quiet recapitulation
    bar(single(60, 14, 'quarter', 'mp'), single(64, 18), single(67, 15), single(64, 18)),
    bar(single(65, 13), single(69, 17), single(67, 15, 'half')),
    bar(single(64, 18), single(67, 15), single(72, 14, 'half')),
    bar(single(71, 19), single(69, 17), single(67, 15, 'half')),
    // mm. 21–24: Coda
    bar(single(65, 13), single(64, 18), single(62, 16), single(65, 13)),
    bar(single(64, 18, 'half'), single(62, 16, 'half')),
    bar(single(67, 15, 'half'), single(71, 19, 'half')),
    bar(single(72, 14, 'whole')),
  ];

  const baseV2: string[] = [
    // mm. 1–4
    bar(single(55, 15, 'half', 'mp'), single(60, 14, 'half')),
    bar(single(60, 14, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'half'), single(62, 16, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    // mm. 5–8
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    bar(single(55, 15, 'whole')),
    // mm. 9–16
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(60, 14, 'half')),
    bar(single(59, 19, 'half'), single(62, 16, 'half')),
    bar(single(60, 14, 'whole')),
    bar(single(64, 18, 'half'), single(65, 13, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    bar(single(62, 16, 'whole')),
    // mm. 17–20
    bar(single(55, 15, 'half'), single(60, 14, 'half')),
    bar(single(60, 14, 'half'), single(62, 16, 'half')),
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    // mm. 21–24
    bar(single(60, 14, 'half'), single(57, 17, 'half')),
    bar(single(60, 14, 'half'), single(59, 19, 'half')),
    bar(single(62, 16, 'half'), single(65, 13, 'half')),
    bar(single(64, 18, 'whole')),
  ];

  const baseVla: string[] = [
    // mm. 1–4 (Alto clef C3 — comfortable C4/G3/E4 range)
    bar(single(52, 18, 'half', 'mp'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(57, 17, 'half')),
    bar(single(59, 19, 'half'), single(55, 15, 'half')),
    // mm. 5–8 (Base: sustained inner voice)
    bar(single(55, 15, 'half'), single(60, 14, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'whole')),
    // mm. 9–16
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'whole')),
    bar(single(57, 17, 'half'), single(60, 14, 'half')),
    bar(single(57, 17, 'half'), single(60, 14, 'half')),
    bar(single(59, 19, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'whole')),
    // mm. 17–20
    bar(single(52, 18, 'half'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(57, 17, 'half')),
    bar(single(55, 15, 'half'), single(55, 15, 'half')),
    // mm. 21–24
    bar(single(57, 17, 'half'), single(53, 13, 'half')),
    bar(single(55, 15, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'whole')),
  ];

  const baseC: string[] = [
    // mm. 1–4
    bar(single(48, 14, 'half', 'mp'), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'half'), single(53, 13, 'half')),
    bar(single(55, 15, 'half'), single(43, 15, 'half')),
    // mm. 5–8
    bar(single(48, 14, 'half'), single(52, 18, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(48, 14, 'whole')),
    // mm. 9–16
    bar(single(45, 17, 'half'), single(52, 18, 'half')),
    bar(single(50, 16, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(48, 14, 'whole')),
    bar(single(45, 17, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(53, 13, 'half')),
    bar(single(55, 15, 'half'), single(43, 15, 'half')),
    bar(single(43, 15, 'whole')),
    // mm. 17–20
    bar(single(48, 14, 'half'), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    // mm. 21–24
    bar(single(53, 13, 'half'), single(50, 16, 'half')),
    bar(single(48, 14, 'half'), single(50, 16, 'half')),
    bar(single(43, 15, 'whole')),
    bar(single(48, 14, 'whole')),
  ];

  // Alice ("ours"):
  // - Renames title -> "Autumn Quartet in C"
  // - Violin I mm. 1–4 (4-bar phrase): ornamented opening melody
  // - Violin I mm. 9–16 (8-bar phrase): soaring high-register development
  // - Violin II mm. 13–16 (4-bar phrase): flowing eighth-note harmonic accompaniment
  // - Violoncello mm. 23–24 (2-bar coda): walking bass cadence
  const oursV1 = [...baseV1];
  oursV1[0] = bar(
    single(60, 14, 'eighth', 'f'),
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(72, 14, 'eighth'),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter')
  );
  oursV1[1] = bar(
    single(65, 13, 'eighth'),
    single(69, 17, 'eighth'),
    single(72, 14, 'quarter'),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter')
  );
  oursV1[2] = bar(
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(69, 17, 'eighth'),
    single(71, 19, 'eighth'),
    single(72, 14, 'half')
  );
  oursV1[3] = bar(single(71, 19, 'quarter'), single(69, 17), single(67, 15, 'half'));

  oursV1[8] = bar(single(72, 14, 'quarter', 'f'), single(76, 18), single(79, 15), single(76, 18));
  oursV1[9] = bar(single(77, 13), single(76, 18), single(74, 16), single(72, 14));
  oursV1[10] = bar(single(74, 16), single(76, 18), single(77, 13), single(79, 15));
  oursV1[11] = bar(single(76, 18, 'half'), single(72, 14, 'half'));
  oursV1[12] = bar(single(76, 18), single(79, 15), single(81, 17), single(79, 15));
  oursV1[13] = bar(single(77, 13), single(76, 18), single(74, 16, 'half'));
  oursV1[14] = bar(single(72, 14), single(74, 16), single(76, 18), single(74, 16));
  oursV1[15] = bar(single(79, 15, 'half'), single(74, 16, 'half'));

  const oursV2 = [...baseV2];
  oursV2[12] = bar(
    single(64, 18, 'eighth', 'mf'),
    single(67, 15, 'eighth'),
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(65, 13, 'eighth'),
    single(69, 17, 'eighth'),
    single(65, 13, 'eighth'),
    single(69, 17, 'eighth')
  );
  oursV2[13] = bar(
    single(65, 13, 'eighth'),
    single(69, 17, 'eighth'),
    single(67, 15, 'eighth'),
    single(65, 13, 'eighth'),
    single(64, 18, 'half')
  );
  oursV2[14] = bar(
    single(62, 16, 'eighth'),
    single(65, 13, 'eighth'),
    single(64, 18, 'eighth'),
    single(62, 16, 'eighth'),
    single(59, 19, 'half')
  );
  oursV2[15] = bar(single(62, 16, 'quarter'), single(64, 18), single(62, 16, 'half'));

  const oursC = [...baseC];
  oursC[22] = bar(single(43, 15), single(45, 17), single(47, 19), single(50, 16));
  oursC[23] = bar(single(48, 14, 'half'), single(36, 14, 'half'));

  // Bob ("theirs"):
  // - Renames title -> "String Quartet No. 1"
  // - Viola mm. 5–8 (4-bar phrase): expressive inner alto-clef counter-melody
  // - Violin I mm. 9–16 (8-bar phrase): tender lyrical line (p)
  // - Violoncello mm. 23–24 (2-bar coda): resonant fifth double-stop cadence (ff)
  const theirsV1 = [...baseV1];
  theirsV1[8] = bar(single(64, 18, 'half', 'p'), single(67, 15, 'quarter'), single(65, 13));
  theirsV1[9] = bar(single(64, 18, 'half'), single(62, 16, 'half'));
  theirsV1[10] = bar(single(60, 14), single(62, 16), single(64, 18, 'half'));
  theirsV1[11] = bar(single(62, 16, 'half'), single(60, 14, 'half'));
  theirsV1[12] = bar(single(65, 13, 'half'), single(69, 17, 'quarter'), single(67, 15));
  theirsV1[13] = bar(single(65, 13, 'half'), single(64, 18, 'half'));
  theirsV1[14] = bar(single(62, 16), single(64, 18), single(65, 13), single(62, 16));
  theirsV1[15] = bar(single(64, 18, 'half'), single(62, 16, 'half'));

  const theirsVla = [...baseVla];
  theirsVla[4] = bar(
    single(55, 15, 'quarter', 'mf'),
    single(57, 17),
    single(59, 19),
    single(60, 14)
  );
  theirsVla[5] = bar(single(62, 16), single(60, 14), single(59, 19), single(57, 17));
  theirsVla[6] = bar(single(55, 15), single(57, 17), single(59, 19), single(55, 15));
  theirsVla[7] = bar(single(57, 17, 'half'), single(55, 15, 'half'));

  const theirsC = [...baseC];
  theirsC[22] = bar(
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
    )
  );
  theirsC[23] = bar(
    chord(
      [
        { pitch: 36, tpc: 14 },
        { pitch: 43, tpc: 15 },
      ],
      'whole'
    )
  );

  return {
    baseMscx: buildQuartetScore({
      title: 'Autumn Quartet (Draft)',
      composer: 'Alice & Bob',
      violin1Bars: baseV1,
      violin2Bars: baseV2,
      violaBars: baseVla,
      celloBars: baseC,
    }),
    oursMscx: buildQuartetScore({
      title: 'Autumn Quartet in C',
      composer: 'Alice & Bob',
      violin1Bars: oursV1,
      violin2Bars: oursV2,
      violaBars: baseVla,
      celloBars: oursC,
    }),
    theirsMscx: buildQuartetScore({
      title: 'String Quartet No. 1',
      composer: 'Alice & Bob',
      violin1Bars: theirsV1,
      violin2Bars: baseV2,
      violaBars: theirsVla,
      celloBars: theirsC,
    }),
    oursLabel: 'Alice',
    theirsLabel: 'Bob',
    scoreName: 'autumn-quartet.mscz',
  };
}
