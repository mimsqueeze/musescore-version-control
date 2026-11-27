/**
 * Builds an authentic MuseScore Studio 4.70 String Quartet (Violin I, Violin II, Viola,
 * Violoncello — 32 measures) styled with Beaufort for LOL + Leland symbols, exercising
 * real-world musical markings, clefs, key/time changes, text, articulations, and spanners:
 *
 * - Title (3-way conflict): Draft vs. Alice vs. Bob
 * - Violin I mm. 1–4 (Alice, 4-bar phrase): ornamented opening with slurs, staccato, accents & cresc. hairpin
 * - Viola mm. 5–8 (Bob, 4-bar phrase): alto-clef counter-melody with "dolce" text, slurs & tenuto
 * - Violin I mm. 9–16 (3-way, 8-bar phrase in 3/4 D major): soaring accented melody (Alice) vs. lyrical slurred line (Bob)
 * - Violin II mm. 13–16 (Alice, 4-bar phrase): "pizz." rhythmic accompaniment (returns "arco" at m.17)
 * - Violoncello mm. 17–20 (3-way, 4-bar phrase): Tenor clef (C4) solo melody (Alice) vs. Bass clef staccato ostinato (Bob)
 * - Viola mm. 21–24 (Bob, 4-bar phrase): Treble clef (G) high bridge (returns Alto clef C3 at m.25)
 * - Violoncello mm. 31–32 (3-way, 2-bar coda with fermata): walking bass (Alice) vs. ff double-stop fifth (Bob)
 */

interface NoteSpec {
  pitch: number;
  tpc: number;
}

interface ChordOpts {
  dur?: string;
  dots?: number;
  dynamic?: string;
  articulation?: string;
  staffText?: string;
  fermata?: boolean;
  slurStart?: boolean;
  slurStop?: boolean;
  hairpinStart?: 0 | 1; // 0 = cresc, 1 = dim
  hairpinStop?: boolean;
  hairpinMeasures?: number;
  slurMeasures?: number;
}

function chord(notes: NoteSpec[], opts: ChordOpts = {}): string {
  const parts: string[] = [];
  if (opts.staffText) {
    parts.push(`          <StaffText><text>${opts.staffText}</text></StaffText>`);
  }
  if (opts.dynamic) {
    parts.push(`          <Dynamic><subtype>${opts.dynamic}</subtype></Dynamic>`);
  }
  if (opts.hairpinStart !== undefined) {
    const mSpan = opts.hairpinMeasures ?? 1;
    parts.push(`          <Spanner type="HairPin">
            <HairPin><subtype>${opts.hairpinStart}</subtype></HairPin>
            <next><location><measures>${mSpan}</measures></location></next>
          </Spanner>`);
  }
  if (opts.hairpinStop) {
    const mSpan = opts.hairpinMeasures ?? 1;
    parts.push(`          <Spanner type="HairPin">
            <prev><location><measures>-${mSpan}</measures></location></prev>
          </Spanner>`);
  }
  if (opts.fermata) {
    parts.push(`          <Fermata><subtype>fermataAbove</subtype></Fermata>`);
  }

  const dur = opts.dur ?? 'quarter';
  const dotsXml = opts.dots ? `\n            <dots>${opts.dots}</dots>` : '';
  const artXml = opts.articulation
    ? `\n            <Articulation><subtype>${opts.articulation}</subtype></Articulation>`
    : '';
  const slurStartXml = opts.slurStart
    ? `\n            <Spanner type="Slur"><Slur/><next><location><measures>${opts.slurMeasures ?? 0}</measures><fractions>1/2</fractions></location></next></Spanner>`
    : '';
  const slurStopXml = opts.slurStop
    ? `\n            <Spanner type="Slur"><prev><location><measures>-${opts.slurMeasures ?? 0}</measures><fractions>-1/2</fractions></location></prev></Spanner>`
    : '';
  const notesXml = notes
    .map((n) => `            <Note><pitch>${n.pitch}</pitch><tpc>${n.tpc}</tpc></Note>`)
    .join('\n');

  parts.push(`          <Chord>${dotsXml}
            <durationType>${dur}</durationType>${artXml}${slurStartXml}${slurStopXml}
${notesXml}
          </Chord>`);

  return parts.join('\n');
}

function single(
  pitch: number,
  tpc: number,
  dur = 'quarter',
  opts: Omit<ChordOpts, 'dur'> = {}
): string {
  return chord([{ pitch, tpc }], { ...opts, dur });
}

function clef(type: string): string {
  return `          <Clef><concertClefType>${type}</concertClefType><transposingClefType>${type}</transposingClefType></Clef>`;
}

function rehearsal(label: string): string {
  return `          <RehearsalMark><text>${label}</text></RehearsalMark>`;
}

function tempo(bpm: number, label: string): string {
  const qps = (bpm / 60).toFixed(4);
  return `          <Tempo><tempo>${qps}</tempo><text>${label}</text></Tempo>`;
}

function keySig(sharps: number): string {
  return `          <KeySig><concertKey>${sharps}</concertKey></KeySig>`;
}

function timeSig(n: number, d: number): string {
  return `          <TimeSig><sigN>${n}</sigN><sigD>${d}</sigD></TimeSig>`;
}

function bar(...items: string[]): string {
  return items.join('\n');
}

function wrapMeasure(
  voiceContent: string,
  opts: { lineBreak?: boolean; len?: string } = {}
): string {
  const lenAttr = opts.len ? ` len="${opts.len}"` : '';
  const breakXml = opts.lineBreak
    ? `      <LayoutBreak><subtype>line</subtype></LayoutBreak>\n`
    : '';
  return `      <Measure${lenAttr}>\n${breakXml}        <voice>\n${voiceContent}\n        </voice>\n      </Measure>`;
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
      .map((content, idx) => {
        // Measures 9–16 (indices 8..15) are in 3/4 waltz meter
        const isWaltz = idx >= 8 && idx <= 15;
        return wrapMeasure(content, {
          len: isWaltz ? '3/4' : undefined,
          lineBreak: withBreaks && (idx + 1) % 4 === 0 && idx < bars.length - 1,
        });
      })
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
      <tempoFontFace>Beaufort for LOL Medium</tempoFontFace>
      <rehearsalMarkFontFace>Beaufort for LOL Heavy</rehearsalMarkFontFace>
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
  // =========================================================================
  // BASE: 32-measure String Quartet
  // mm.1-8: 4/4 C major (Allegro moderato)
  // mm.9-16: 3/4 D major (Andante waltz)
  // mm.17-32: 4/4 C major (Tempo I -> Coda with fermata)
  // =========================================================================
  const baseV1: string[] = [
    // mm. 1–4 (4/4 C major)
    bar(keySig(0), timeSig(4, 4), tempo(116, 'Allegro moderato'), single(60, 14, 'quarter', { dynamic: 'mf' }), single(64, 18), single(67, 15), single(64, 18)),
    bar(single(65, 13), single(69, 17), single(67, 15, 'half')),
    bar(single(64, 18), single(65, 13), single(67, 15), single(69, 17)),
    bar(single(67, 15, 'half'), single(62, 16, 'half')),
    // mm. 5–8 ([A])
    bar(rehearsal('A'), single(64, 18), single(67, 15), single(72, 14, 'half')),
    bar(single(71, 19), single(69, 17), single(67, 15, 'half')),
    bar(single(65, 13), single(64, 18), single(62, 16), single(64, 18)),
    bar(single(60, 14, 'whole')),
    // mm. 9–16 ([B] 3/4 D major)
    bar(rehearsal('B'), keySig(2), timeSig(3, 4), tempo(92, 'Andante'), single(66, 20, 'half', { dynamic: 'mp' }), single(69, 17)),
    bar(single(71, 19, 'half'), single(69, 17)),
    bar(single(67, 15), single(66, 20), single(64, 18)),
    bar(single(62, 16, 'half', { dots: 1 })),
    bar(single(69, 17, 'half'), single(74, 16)),
    bar(single(73, 21, 'half'), single(71, 19)),
    bar(single(69, 17), single(67, 15), single(66, 20)),
    bar(single(69, 17, 'half', { dots: 1 })),
    // mm. 17–24 ([C] 4/4 C major, Tempo I)
    bar(rehearsal('C'), keySig(0), timeSig(4, 4), tempo(116, 'Tempo I'), single(64, 18, 'half', { dynamic: 'mp' }), single(67, 15, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(64, 18, 'half')),
    bar(single(60, 14, 'whole')),
    bar(single(64, 18, 'half'), single(67, 15, 'half')),
    bar(single(69, 17, 'half'), single(67, 15, 'half')),
    bar(single(65, 13, 'half'), single(62, 16, 'half')),
    bar(single(64, 18, 'whole')),
    // mm. 25–32 ([D] Recapitulation & Coda)
    bar(rehearsal('D'), single(60, 14, 'quarter', { dynamic: 'mf' }), single(64, 18), single(67, 15), single(64, 18)),
    bar(single(65, 13), single(69, 17), single(67, 15, 'half')),
    bar(single(64, 18), single(67, 15), single(72, 14, 'half')),
    bar(single(71, 19), single(69, 17), single(67, 15, 'half')),
    bar(single(65, 13), single(64, 18), single(62, 16), single(65, 13)),
    bar(single(64, 18, 'half', { staffText: 'molto rit.' }), single(62, 16, 'half')),
    bar(single(67, 15, 'half'), single(71, 19, 'half')),
    bar(single(72, 14, 'whole', { fermata: true })),
  ];

  const baseV2: string[] = [
    // mm. 1–4
    bar(keySig(0), timeSig(4, 4), single(55, 15, 'half', { dynamic: 'mp' }), single(60, 14, 'half')),
    bar(single(60, 14, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'half'), single(62, 16, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    // mm. 5–8
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    bar(single(55, 15, 'whole')),
    // mm. 9–16 (3/4 D major)
    bar(keySig(2), timeSig(3, 4), single(62, 16, 'half', { dots: 1, dynamic: 'p' })),
    bar(single(62, 16, 'half'), single(64, 18)),
    bar(single(62, 16, 'half'), single(61, 21)),
    bar(single(57, 17, 'half', { dots: 1 })),
    bar(single(62, 16, 'half'), single(66, 20)),
    bar(single(64, 18, 'half'), single(62, 16)),
    bar(single(61, 21, 'half'), single(62, 16)),
    bar(single(61, 21, 'half', { dots: 1 })),
    // mm. 17–24 (4/4 C major)
    bar(keySig(0), timeSig(4, 4), single(60, 14, 'half', { staffText: 'arco' }), single(60, 14, 'half')),
    bar(single(60, 14, 'half'), single(59, 19, 'half')),
    bar(single(57, 17, 'half'), single(59, 19, 'half')),
    bar(single(55, 15, 'whole')),
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(65, 13, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'whole')),
    // mm. 25–32
    bar(single(55, 15, 'half', { dynamic: 'mp' }), single(60, 14, 'half')),
    bar(single(60, 14, 'half'), single(62, 16, 'half')),
    bar(single(60, 14, 'half'), single(64, 18, 'half')),
    bar(single(62, 16, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'half'), single(57, 17, 'half')),
    bar(single(60, 14, 'half'), single(59, 19, 'half')),
    bar(single(62, 16, 'half'), single(65, 13, 'half')),
    bar(single(64, 18, 'whole', { fermata: true })),
  ];

  const baseVla: string[] = [
    // mm. 1–4
    bar(keySig(0), timeSig(4, 4), single(52, 18, 'half', { dynamic: 'mp' }), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(57, 17, 'half')),
    bar(single(59, 19, 'half'), single(55, 15, 'half')),
    // mm. 5–8
    bar(single(55, 15, 'half'), single(60, 14, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'whole')),
    // mm. 9–16 (3/4 D major)
    bar(keySig(2), timeSig(3, 4), single(57, 17, 'half', { dots: 1, dynamic: 'p' })),
    bar(single(55, 15, 'half', { dots: 1 })),
    bar(single(57, 17, 'half'), single(55, 15)),
    bar(single(54, 20, 'half', { dots: 1 })),
    bar(single(57, 17, 'half', { dots: 1 })),
    bar(single(59, 19, 'half'), single(57, 17)),
    bar(single(55, 15, 'half'), single(57, 17)),
    bar(single(57, 17, 'half', { dots: 1 })),
    // mm. 17–24 (4/4 C major)
    bar(keySig(0), timeSig(4, 4), single(55, 15, 'half'), single(52, 18, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'whole')),
    bar(single(55, 15, 'half'), single(60, 14, 'half')),
    bar(single(57, 17, 'half'), single(60, 14, 'half')),
    bar(single(59, 19, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'whole')),
    // mm. 25–32 (explicit C3 clef safety restore at m.25 if Treble clef was chosen in mm.21-24)
    bar(clef('C3'), single(52, 18, 'half', { dynamic: 'mp' }), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(57, 17, 'half')),
    bar(single(55, 15, 'half'), single(55, 15, 'half')),
    bar(single(57, 17, 'half'), single(53, 13, 'half')),
    bar(single(55, 15, 'half'), single(55, 15, 'half')),
    bar(single(55, 15, 'half'), single(59, 19, 'half')),
    bar(single(60, 14, 'whole', { fermata: true })),
  ];

  const baseC: string[] = [
    // mm. 1–4
    bar(keySig(0), timeSig(4, 4), single(48, 14, 'half', { dynamic: 'mp' }), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'half'), single(53, 13, 'half')),
    bar(single(55, 15, 'half'), single(43, 15, 'half')),
    // mm. 5–8
    bar(single(48, 14, 'half'), single(52, 18, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(48, 14, 'whole')),
    // mm. 9–16 (3/4 D major)
    bar(keySig(2), timeSig(3, 4), single(50, 16, 'half', { dots: 1, dynamic: 'p' })),
    bar(single(43, 15, 'half', { dots: 1 })),
    bar(single(45, 17, 'half'), single(45, 17)),
    bar(single(50, 16, 'half', { dots: 1 })),
    bar(single(50, 16, 'half', { dots: 1 })),
    bar(single(47, 19, 'half'), single(43, 15)),
    bar(single(45, 17, 'half'), single(45, 17)),
    bar(single(45, 17, 'half', { dots: 1 })),
    // mm. 17–24 (4/4 C major)
    bar(keySig(0), timeSig(4, 4), single(48, 14, 'half'), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(48, 14, 'whole')),
    // Explicit F clef restore at m.21 if Tenor clef (C4) was accepted in mm.17-20
    bar(clef('F'), single(48, 14, 'half'), single(52, 18, 'half')),
    bar(single(53, 13, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(48, 14, 'whole')),
    // mm. 25–32
    bar(single(48, 14, 'half', { dynamic: 'mp' }), single(55, 15, 'half')),
    bar(single(53, 13, 'half'), single(55, 15, 'half')),
    bar(single(52, 18, 'half'), single(48, 14, 'half')),
    bar(single(50, 16, 'half'), single(43, 15, 'half')),
    bar(single(53, 13, 'half'), single(50, 16, 'half')),
    bar(single(48, 14, 'half'), single(50, 16, 'half')),
    bar(single(43, 15, 'whole')),
    bar(single(48, 14, 'whole', { fermata: true })),
  ];

  // =========================================================================
  // ALICE ("ours"):
  // - Title -> "Autumn Quartet in C"
  // - Violin I mm. 1–4: staccato, accents, slurs & crescendo hairpin
  // - Violin I mm. 9–16 (3/4 D major): soaring high-register f melody with accents & hairpins
  // - Violin II mm. 13–16: pizz. waltz accompaniment
  // - Violoncello mm. 17–20: Tenor clef (C4) expressive solo melody!
  // - Violoncello mm. 31–32: walking bass cadence with fermata
  // =========================================================================
  const oursV1 = [...baseV1];
  oursV1[0] = bar(
    keySig(0),
    timeSig(4, 4),
    tempo(116, 'Allegro moderato'),
    single(60, 14, 'eighth', { dynamic: 'mf', slurStart: true }),
    single(64, 18, 'eighth'),
    single(67, 15, 'eighth'),
    single(72, 14, 'eighth', { slurStop: true }),
    single(71, 19, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(67, 15, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  oursV1[1] = bar(
    single(65, 13, 'eighth', { hairpinStart: 0, hairpinMeasures: 2 }),
    single(69, 17, 'eighth'),
    single(72, 14, 'quarter', { articulation: 'articAccentAbove' }),
    single(71, 19, 'quarter'),
    single(67, 15, 'quarter')
  );
  oursV1[2] = bar(
    single(64, 18, 'eighth', { slurStart: true }),
    single(67, 15, 'eighth'),
    single(69, 17, 'eighth'),
    single(71, 19, 'eighth', { slurStop: true }),
    single(72, 14, 'half', { articulation: 'articAccentAbove' })
  );
  oursV1[3] = bar(
    single(71, 19, 'quarter', { hairpinStop: true, hairpinMeasures: 2, dynamic: 'f' }),
    single(69, 17, 'quarter', { articulation: 'articTenutoAbove' }),
    single(67, 15, 'half')
  );

  // Violin I mm. 9–16 (3/4 D major — Alice: dramatic high register)
  oursV1[8] = bar(
    rehearsal('B'),
    keySig(2),
    timeSig(3, 4),
    tempo(92, 'Andante'),
    single(74, 16, 'quarter', { dynamic: 'f', articulation: 'articAccentAbove' }),
    single(78, 20),
    single(81, 17)
  );
  oursV1[9] = bar(
    single(79, 15, 'quarter', { dots: 1 }),
    single(78, 20, 'eighth'),
    single(76, 18)
  );
  oursV1[10] = bar(
    single(74, 16, 'quarter', { slurStart: true }),
    single(76, 18),
    single(78, 20, 'quarter', { slurStop: true })
  );
  oursV1[11] = bar(single(74, 16, 'half', { dots: 1, articulation: 'articTenutoAbove' }));
  oursV1[12] = bar(
    single(78, 20, 'quarter', { hairpinStart: 0, hairpinMeasures: 2 }),
    single(81, 17),
    single(83, 19)
  );
  oursV1[13] = bar(single(81, 17, 'half'), single(79, 15));
  oursV1[14] = bar(
    single(78, 20, 'quarter', { hairpinStop: true, hairpinMeasures: 2, dynamic: 'ff' }),
    single(76, 18),
    single(73, 21)
  );
  oursV1[15] = bar(single(74, 16, 'half', { dots: 1, articulation: 'articAccentAbove' }));

  // Violin II mm. 13–16 (Alice: pizzicato waltz accompaniment)
  const oursV2 = [...baseV2];
  oursV2[12] = bar(
    single(62, 16, 'quarter', { staffText: 'pizz.', dynamic: 'mf' }),
    single(66, 20, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(69, 17, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  oursV2[13] = bar(
    single(64, 18, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(67, 15, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(71, 19, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  oursV2[14] = bar(
    single(61, 21, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(64, 18, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(69, 17, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  oursV2[15] = bar(
    single(62, 16, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(66, 20, 'half')
  );

  // Violoncello mm. 17–20 (Alice: Tenor clef C4 lyrical cello solo!)
  const oursC = [...baseC];
  oursC[16] = bar(
    keySig(0),
    timeSig(4, 4),
    clef('C4'),
    single(60, 14, 'quarter', { staffText: 'espressivo', dynamic: 'mf', slurStart: true }),
    single(64, 18),
    single(67, 15, 'quarter', { slurStop: true }),
    single(64, 18)
  );
  oursC[17] = bar(
    single(65, 13, 'quarter', { dots: 1 }),
    single(64, 18, 'eighth'),
    single(62, 16, 'half', { articulation: 'articTenutoAbove' })
  );
  oursC[18] = bar(
    single(60, 14, 'quarter', { slurStart: true }),
    single(62, 16),
    single(64, 18, 'quarter', { slurStop: true }),
    single(59, 19)
  );
  oursC[19] = bar(single(60, 14, 'whole'));

  // Violoncello mm. 31–32 (Alice: walking bass cadence)
  oursC[30] = bar(single(43, 15), single(45, 17), single(47, 19), single(50, 16));
  oursC[31] = bar(single(48, 14, 'half'), single(36, 14, 'half', { fermata: true }));

  // =========================================================================
  // BOB ("theirs"):
  // - Title -> "String Quartet No. 1"
  // - Viola mm. 5–8: "dolce" counter-melody with slurs & tenuto
  // - Violin I mm. 9–16 (3/4 D major): tender p espressivo line with dim. hairpin
  // - Violoncello mm. 17–20: Bass clef driving staccato/marcato ostinato
  // - Viola mm. 21–24: Treble clef (G) high bridge!
  // - Violoncello mm. 31–32: ff resonant fifth double-stop + fermata
  // =========================================================================
  const theirsV1 = [...baseV1];
  theirsV1[8] = bar(
    rehearsal('B'),
    keySig(2),
    timeSig(3, 4),
    tempo(92, 'Andante'),
    single(66, 20, 'half', { staffText: 'espressivo', dynamic: 'p', slurStart: true }),
    single(69, 17, 'quarter', { slurStop: true })
  );
  theirsV1[9] = bar(
    single(67, 15, 'half', { articulation: 'articTenutoAbove' }),
    single(66, 20)
  );
  theirsV1[10] = bar(
    single(64, 18, 'quarter', { slurStart: true }),
    single(66, 20),
    single(67, 15, 'quarter', { slurStop: true })
  );
  theirsV1[11] = bar(single(66, 20, 'half', { dots: 1 }));
  theirsV1[12] = bar(
    single(69, 17, 'half', { hairpinStart: 1, hairpinMeasures: 2 }),
    single(67, 15)
  );
  theirsV1[13] = bar(single(66, 20, 'half'), single(64, 18));
  theirsV1[14] = bar(
    single(62, 16, 'quarter', { hairpinStop: true, hairpinMeasures: 2, dynamic: 'pp' }),
    single(64, 18),
    single(61, 21)
  );
  theirsV1[15] = bar(single(62, 16, 'half', { dots: 1 }));

  // Viola mm. 5–8 (Bob: dolce counter-melody) + mm. 21–24 (Bob: Treble clef G bridge!)
  const theirsVla = [...baseVla];
  theirsVla[4] = bar(
    single(55, 15, 'quarter', { staffText: 'dolce', dynamic: 'mf', slurStart: true }),
    single(57, 17),
    single(59, 19, 'quarter', { slurStop: true }),
    single(60, 14)
  );
  theirsVla[5] = bar(
    single(62, 16, 'quarter', { articulation: 'articTenutoAbove' }),
    single(60, 14),
    single(59, 19),
    single(57, 17)
  );
  theirsVla[6] = bar(
    single(55, 15, 'quarter', { slurStart: true }),
    single(57, 17),
    single(59, 19, 'quarter', { slurStop: true }),
    single(55, 15)
  );
  theirsVla[7] = bar(single(57, 17, 'half'), single(55, 15, 'half'));

  theirsVla[20] = bar(
    clef('G'),
    single(67, 15, 'quarter', { staffText: 'cantabile', dynamic: 'mf', slurStart: true }),
    single(69, 17),
    single(71, 19, 'quarter', { slurStop: true }),
    single(72, 14)
  );
  theirsVla[21] = bar(
    single(71, 19, 'half', { articulation: 'articTenutoAbove' }),
    single(69, 17, 'half')
  );
  theirsVla[22] = bar(
    single(67, 15),
    single(65, 13),
    single(64, 18),
    single(62, 16)
  );
  theirsVla[23] = bar(single(64, 18, 'whole'));

  // Violoncello mm. 17–20 (Bob: Bass clef staccato/marcato ostinato) + mm. 31–32 (ff fifth)
  const theirsC = [...baseC];
  theirsC[16] = bar(
    keySig(0),
    timeSig(4, 4),
    single(48, 14, 'quarter', { dynamic: 'mf', articulation: 'articMarcatoAbove' }),
    single(55, 15, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(48, 14, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(55, 15, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  theirsC[17] = bar(
    single(53, 13, 'quarter', { articulation: 'articMarcatoAbove', hairpinStart: 0, hairpinMeasures: 2 }),
    single(48, 14, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(53, 13, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(48, 14, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  theirsC[18] = bar(
    single(50, 16, 'quarter', { articulation: 'articMarcatoAbove' }),
    single(43, 15, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(47, 19, 'quarter', { articulation: 'articStaccatoAbove' }),
    single(50, 16, 'quarter', { articulation: 'articStaccatoAbove' })
  );
  theirsC[19] = bar(
    single(48, 14, 'half', { hairpinStop: true, hairpinMeasures: 2, dynamic: 'f', articulation: 'articAccentAbove' }),
    single(36, 14, 'half')
  );

  theirsC[30] = bar(
    chord(
      [
        { pitch: 43, tpc: 15 },
        { pitch: 50, tpc: 16 },
      ],
      { dur: 'half', dynamic: 'ff', articulation: 'articAccentAbove' }
    ),
    chord(
      [
        { pitch: 43, tpc: 15 },
        { pitch: 47, tpc: 19 },
      ],
      { dur: 'half' }
    )
  );
  theirsC[31] = bar(
    chord(
      [
        { pitch: 36, tpc: 14 },
        { pitch: 43, tpc: 15 },
      ],
      { dur: 'whole', fermata: true }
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
