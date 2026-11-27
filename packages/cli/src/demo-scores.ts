/**
 * Builds an authentic MuseScore Studio 4.70 Violin + Cello Duet (24 measures, 6 systems)
 * styled with Beaufort for LOL + Leland symbols, showcasing realistic phrase-level
 * musical collaboration and 3-way manual review:
 *
 * - Score Title (3-way conflict): Draft vs. Alice vs. Bob
 * - Violin mm. 1–4 (Ours only, 4-bar phrase): Alice adds flowing eighth-note ornamentation
 * - Cello mm. 5–8 (Theirs only, 4-bar phrase): Bob writes a lyrical cello counter-melody
 * - Violin mm. 9–16 (3-way conflict, 8-bar phrase across 2 systems!):
 *     Alice writes a soaring dramatic upper-register melody; Bob writes a tender lyrical line
 * - mm. 17–22: Unchanged recapitulation for musical breathing room
 * - Cello mm. 23–24 (3-way conflict, 2-bar final cadence):
 *     Alice writes a walking bass resolution; Bob finishes with a resonant double-stop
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

function buildDuetScore(opts: {
  title: string;
  composer: string;
  violinBars: string[];
  celloBars: string[];
}): string {
  const violinMeasures = opts.violinBars.map((content, idx) =>
    wrapMeasure(content, {
      first: idx === 0,
      lineBreak: (idx + 1) % 4 === 0 && idx < opts.violinBars.length - 1,
    })
  );
  const celloMeasures = opts.celloBars.map((content, idx) =>
    wrapMeasure(content, { first: idx === 0 })
  );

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
${violinMeasures.join('\n')}
    </Staff>
    <Staff id="2">
${celloMeasures.join('\n')}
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
  // Base 24-measure duet in C major (6 systems of 4 bars)
  const baseV: string[] = [
    // mm. 1–4: Opening theme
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
  // - Renames title -> "Autumn Duet in C"
  // - Violin mm. 1–4 (4-bar phrase): lively eighth-note opening ornamentation
  // - Violin mm. 9–16 (8-bar phrase): soaring dramatic high-register melody (f)
  // - Cello mm. 23–24 (2-bar coda): walking bass resolution
  const oursV = [...baseV];
  oursV[0] = bar(
    single(60, 14, 'eighth', 'f'),
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(72, 14, 'eighth'),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter')
  );
  oursV[1] = bar(
    single(65, 13, 'eighth'),
    single(69, 17, 'eighth'),
    single(72, 14, 'quarter'),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter')
  );
  oursV[2] = bar(
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(69, 17, 'eighth'),
    single(71, 19, 'eighth'),
    single(72, 14, 'half')
  );
  oursV[3] = bar(single(71, 19, 'quarter'), single(69, 17), single(67, 15, 'half'));

  // 8-bar Violin phrase mm. 9–16 (Alice: soaring high register)
  oursV[8] = bar(single(72, 14, 'quarter', 'f'), single(76, 18), single(79, 15), single(76, 18));
  oursV[9] = bar(single(77, 13), single(76, 18), single(74, 16), single(72, 14));
  oursV[10] = bar(single(74, 16), single(76, 18), single(77, 13), single(79, 15));
  oursV[11] = bar(single(76, 18, 'half'), single(72, 14, 'half'));
  oursV[12] = bar(single(76, 18), single(79, 15), single(81, 17), single(79, 15));
  oursV[13] = bar(single(77, 13), single(76, 18), single(74, 16, 'half'));
  oursV[14] = bar(single(72, 14), single(74, 16), single(76, 18), single(74, 16));
  oursV[15] = bar(single(79, 15, 'half'), single(74, 16, 'half'));

  const oursC = [...baseC];
  oursC[22] = bar(single(43, 15), single(45, 17), single(47, 19), single(50, 16));
  oursC[23] = bar(single(48, 14, 'half'), single(36, 14, 'half'));

  // Bob ("theirs"):
  // - Renames title -> "Nocturne for Violin & Cello"
  // - Cello mm. 5–8 (4-bar phrase): lyrical moving cello counter-melody
  // - Violin mm. 9–16 (8-bar phrase): tender lyrical line (p)
  // - Cello mm. 23–24 (2-bar coda): resonant fifth double-stop cadence (ff)
  const theirsV = [...baseV];
  theirsV[8] = bar(single(64, 18, 'half', 'p'), single(67, 15, 'quarter'), single(65, 13));
  theirsV[9] = bar(single(64, 18, 'half'), single(62, 16, 'half'));
  theirsV[10] = bar(single(60, 14), single(62, 16), single(64, 18, 'half'));
  theirsV[11] = bar(single(62, 16, 'half'), single(60, 14, 'half'));
  theirsV[12] = bar(single(65, 13, 'half'), single(69, 17, 'quarter'), single(67, 15));
  theirsV[13] = bar(single(65, 13, 'half'), single(64, 18, 'half'));
  theirsV[14] = bar(single(62, 16), single(64, 18), single(65, 13), single(62, 16));
  theirsV[15] = bar(single(64, 18, 'half'), single(62, 16, 'half'));

  const theirsC = [...baseC];
  theirsC[4] = bar(single(48, 14, 'quarter', 'mf'), single(50, 16), single(52, 18), single(55, 15));
  theirsC[5] = bar(single(53, 13), single(52, 18), single(50, 16), single(55, 15));
  theirsC[6] = bar(single(52, 18), single(50, 16), single(48, 14), single(47, 19));
  theirsC[7] = bar(single(48, 14, 'half'), single(43, 15, 'half'));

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
    baseMscx: buildDuetScore({
      title: 'Autumn Duet (Draft)',
      composer: 'Alice & Bob',
      violinBars: baseV,
      celloBars: baseC,
    }),
    oursMscx: buildDuetScore({
      title: 'Autumn Duet in C',
      composer: 'Alice & Bob',
      violinBars: oursV,
      celloBars: oursC,
    }),
    theirsMscx: buildDuetScore({
      title: 'Nocturne for Violin & Cello',
      composer: 'Alice & Bob',
      violinBars: theirsV,
      celloBars: theirsC,
    }),
    oursLabel: 'Alice',
    theirsLabel: 'Bob',
    scoreName: 'autumn-duet.mscz',
  };
}
