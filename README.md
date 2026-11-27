# musescore-version-control

Git-backed semantic version control and visual merge conflict resolver for **MuseScore Studio 4** (`.mscz` / `.mscx`).

Collaborate on sheet music using Git & GitHub as your source of truth without raw XML merge nightmares:

- **Deterministic `.mscz` unpacking & canonicalization:** Unpacks `.mscz` archives into clean, LF-formatted `.mscx` XML while stripping ephemeral UI/audio caches (`viewsettings.json`, `audiosettings.json`, thumbnails) so Git diffs only capture real musical changes.
- **100% Manual 3-Way Musical Review (`@musescore-vcs/core`):**
  - Never auto-merges silently (because vertical harmony across staves matters in music): starts from `Base` and surfaces every modified header text (`Title`, `Composer`), metadata tag, and contiguous musical phrase (e.g., `Violin I · mm. 9–16`) chronologically by starting measure.
  - Ignores volatile MuseScore `<eid>` churn via canonical XML comparison.
  - Flags cross-measure spanner warnings (slurs, ties, hairpins) when a change crosses an unresolved barline.
- **Instant Visual Sheet-Music Merge Resolver (`@musescore-vcs/web` + `@musescore-vcs/cli`):**
  - Renders authentic MuseScore Studio 4 SVG engraving on archival warm paper (`#f8f4e8`) with clickable score overlays and Light/Dark editorial themes.
  - **Horizontal (Continuous) mode:** 0 ms exact vertical-column SVG stitching across all staves (including cross-staff overlaps) with zero barline or hairpin artifacts, bottom conflict dock, and cursor-anchored `Ctrl+Scroll`/pinch zoom.
  - **Page mode:** Full multi-page score layout with left conflict menu, smooth auto-scroll, and native background MuseScore re-engraving.
  - **Keyboard-first workflow:** `1`–`3` to choose an option card, `←` / `→` to step chronologically through changes.
  - Exports a valid, deterministic `.mscz` ready to open directly in MuseScore Studio 4.

---

## Project Structure

```text
musescore-version-control/
├── packages/
│   ├── core/        # .mscz archive unpack/repack, XML canonicalizer, semantic diff, 3-way AST merge, horizontal column stitch planner
│   ├── cli/         # Git workflow CLI (`msvcs`), MuseScore 4 headless SVG/.mpos renderer, local API server, 32-bar String Quartet demo
│   └── web/         # React + Vite + Tailwind visual merge conflict resolver UI
└── plugin/          # Starter MuseScore Studio 4 QML plugin bridge
```

## Quick Start

```powershell
cd C:\Users\minsi\GitHub\musescore-version-control
npm install
npm run build
npm test
```

### Launch the Interactive Demo

Spin up a 32-measure String Quartet demo (`Violin I`, `Violin II`, `Viola`, `Violoncello`) exercising mid-score clef changes, key/time signature changes, rehearsal marks, dynamics, slurs, hairpins, fermatas, and overlapping cross-staff phrases:

```powershell
cd C:\Users\minsi\GitHub\musescore-version-control
npm run cli -- demo
```

Then open **http://127.0.0.1:4173** in your browser. Click any option card (or press `1`–`3`) to select **Alice / Bob / Base**, step through changes with `←` / `→`, and click **Export `.mscz`** once all changes are reviewed.

## CLI Workflow (Git + GitHub)

```powershell
# 1. Track a MuseScore file in a Git repository (unpacks into <name>.msvcs/)
msvcs save my-piece.mscz -m "Initial draft"

# 2. View semantic musical diff between branches or commits
msvcs diff my-piece.mscz main feat/cello-part

# 3. 3-way semantic merge (opens the Visual Merge Resolver UI for manual review)
msvcs merge my-piece.mscz feat/cello-part

# 4. Repack tracked XML back into .mscz after git pull / git checkout
msvcs pack my-piece.msvcs my-piece.mscz
```

## Roadmap

- [ ] `<eid>`-based measure alignment for mid-score measure insertions and deletions
- [ ] Audio playback preview (MIDI/MP3 via MuseScore CLI) inside conflict cards
- [ ] Automatic spanner/tie repair across resolved measure boundaries
- [ ] Full MuseScore 4 QML plugin integration with one-click Pull/Commit/Merge
