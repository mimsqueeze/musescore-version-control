# musescore-version-control

A visual 3-way merge conflict resolver and version-control proof of concept for **MuseScore Studio 4** (`.mscz` / `.mscx`).

> **Status:** Early proof of concept focused on **visual musical merge conflict resolution** (parsing, diffing, merging, and instantly rendering conflicting MuseScore phrases).

![Visual Merge Conflict Resolver Demo](docs/demo.gif)

---

## Why This Exists (The Vision)

Collaborating on sheet music currently is kind of a pain because two arrangers can't work on one score at the same time in MuseScore due to there not being a way to resolve conflicts or merge scores cleanly. 

I suppose the goal of this project is a **convenient, zero-friction score syncing tool** (possibly using Git/GitHub under the hood as a way to host the score):

1. **Effortless normal edits:** Collaborators share a hosted score that auto-syncs with their computer. When only one person edits, saving and syncing happens silently with no conflicts.
2. **Visual conflict resolution when edits collide:** If Person A and Person B both pull the same score snapshot (`Base`), Person A saves and syncs first, and Person B later tries to save and sync, the tool compares both edits against that common historical `Base` and opens this **visual sheet-music merge resolver** so musicians can compare phrases directly on engraved staves before completing the sync.

---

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
