# musescore-version-control

A visual 3-way merge conflict resolver and version-control proof of concept for **MuseScore Studio 4** (`.mscz` / `.mscx`).

> **Status:** Early proof of concept focused on **visual musical merge conflict resolution** (parsing, diffing, merging, and instantly rendering conflicting MuseScore phrases). The broader collaborative syncing & Git integration layer is in early scaffolding and has not yet been end-to-end hardened.

![Visual Merge Conflict Resolver Demo](docs/demo.gif)

---

## Why This Exists (The Vision)

Collaborating on sheet music usually devolves into `Piece_v3_FINAL_bob_edits2.mscz` — because `.mscz` files are zipped XML archives where raw text diffs are unreadable for musicians.

The long-term goal of this project is a **convenient, zero-friction score syncing tool** (using Git/GitHub under the hood without forcing musicians to run Git commands):

1. **Effortless normal edits:** Collaborators share a hosted score that auto-syncs with their computer. When only one person edits, saving and syncing happens silently with no conflicts.
2. **Visual conflict resolution when edits collide:** If Person A and Person B both pull the same score snapshot (`Base`), Person A saves and syncs first, and Person B later tries to save and sync, the tool compares both edits against that common historical `Base` and opens this **visual sheet-music merge resolver** so musicians can compare phrases directly on engraved staves before completing the sync.

---

## What Works Today

- **100% manual musical review against `Base`:** No silent auto-merging (since vertical harmony across instruments matters in music). Contiguous edited measures on a staff are grouped into readable musical phrases (e.g., `Violin I · mm. 9–16`) and ordered **chronologically by starting measure**.
- **0 ms exact Horizontal mode (Vertical-Column SVG Stitching):** Pre-renders `Base`, `Ours`, `Theirs`, and any cross-staff overlap combinations once via headless MuseScore Studio 4 CLI, then stitches native full-height measure columns edge-to-edge in the browser — instant switching with exact barlines, hairpins, slurs, clefs, dynamics, and rehearsal marks.
- **Page mode & Light/Dark themes:** Full multi-page layout with left conflict inspector, smooth auto-scrolling to each change, canvas-only zoom (`Ctrl + Scroll` / trackpad pinch), and warm archival sheet-music styling (`#f8f4e8`).
- **Keyboard-first workflow:** Click any option card (or press `1`–`3`) to choose **Alice / Bob / Base**, and press `←` / `→` to step through changes.
- **Deterministic `.mscz` round-tripping:** Unpacks `.mscz` into canonical LF-formatted `.mscx` XML (stripping ephemeral UI/audio caches and ignoring volatile `<eid>` churn) and exports a valid `.mscz` ready to open in MuseScore Studio 4.

### Screenshots

| Horizontal Mode (3-Way Phrase Comparison) | Page Mode (Mid-Score Clef Conflict) |
| :---: | :---: |
| ![Horizontal Mode](docs/screenshot-horizontal.png) | ![Page Mode](docs/screenshot-page.png) |

---

## Try the Interactive Demo

**Prerequisites:** [Node.js](https://nodejs.org/) (v20+) and [MuseScore Studio 4](https://musescore.org/) installed locally.

```powershell
git clone https://github.com/mimsqueeze/musescore-version-control.git
cd musescore-version-control
npm install
npm run build
npm test
npm run cli -- demo
```

Then open **http://127.0.0.1:4173** in your browser. The demo loads a 32-measure String Quartet (`Violin I`, `Violin II`, `Viola`, `Violoncello`) exercising title conflicts, mid-score clef changes, key/time signature changes, rehearsal marks, dynamics, slurs, hairpins, fermatas, and overlapping cross-staff phrases.

---

## Project Structure

```text
musescore-version-control/
├── packages/
│   ├── core/        # .mscz unpack/repack, XML canonicalizer, semantic diff, 3-way merge, stitch planner
│   ├── cli/         # Local API server, headless MuseScore 4 SVG/.mpos renderer, demo scenario, early Git CLI (`msvcs`)
│   └── web/         # React + Vite + Tailwind visual merge conflict resolver UI
├── plugin/          # Early starter MuseScore Studio 4 QML plugin bridge
└── docs/            # Demo GIF and screenshots
```

## Roadmap

- [ ] End-to-end collaborative syncing workflow (automatic background sync + historical `Base` ancestor detection)
- [ ] Seamless desktop/plugin integration so musicians never touch a terminal or raw Git commands
- [ ] `<eid>`-based measure alignment for mid-score measure insertions and deletions
- [ ] Audio playback preview inside option cards (compare phrases by ear as well as by sight)
- [ ] Automatic spanner/tie repair across resolved measure boundaries
