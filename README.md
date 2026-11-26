# musescore-vcs

Git-backed semantic version control and visual merge conflict resolver for **MuseScore Studio 4** (`.mscz` / `.mscx`).

Collaborate on sheet music using Git & GitHub as your source of truth without raw XML merge nightmares:

- **Deterministic `.mscz` unpacking & canonicalization:** Unpacks `.mscz` archives into clean, LF-formatted `.mscx` XML while stripping ephemeral UI/audio caches (`viewsettings.json`, `audiosettings.json`, thumbnails) so Git diffs only capture real musical changes.
- **Semantic 3-way musical AST merge (`@musescore-vcs/core`):**
  - Auto-merges non-overlapping edits across different staves and measures.
  - Auto-merges disjoint `<voice>` layers inside the same measure (e.g., Voice 1 melody + Voice 2 harmony).
  - Ignores MuseScore `<eid>` churn when checking musical equivalence.
  - Flags cross-measure spanner warnings (slurs, ties, hairpins) when a conflict crosses a barline.
- **Visual Sheet-Music Conflict Resolver UI (`@musescore-vcs/web` + `@musescore-vcs/cli`):**
  - Slices conflicting measures into standalone `.mscx` excerpts (carrying forward clef, key, and time signatures) and renders **Ours vs. Theirs vs. Base** with live MuseScore Studio 4 CLI SVG engraving.
  - Shows human-readable note summaries alongside optional raw XML inspection and a full merged score preview.
  - Exports a valid, deterministic `.mscz` ready to open directly in MuseScore Studio.

---

## Project Structure

```text
musescore-vcs/
├── packages/
│   ├── core/        # .mscz archive unpack/repack, XML canonicalizer, semantic diff, 3-way AST merge, measure excerpt slicer
│   ├── cli/         # Git workflow CLI (`msvcs`), MuseScore 4 headless SVG renderer, local API server
│   └── web/         # React + Vite + Tailwind visual merge conflict resolver UI
└── plugin/          # Starter MuseScore Studio 4 QML plugin bridge
```

## Quick Start

```powershell
cd C:\Users\minsi\GitHub\musescore-vcs
npm install
npm run build
npm test
```

### Launch the Interactive Demo

Spin up a sample 2-staff Violin & Cello duet with auto-merged edits (including disjoint voices) and live sheet-music merge conflicts:

```powershell
cd C:\Users\minsi\GitHub\musescore-vcs
npm run cli -- demo
```

Then open **http://127.0.0.1:4173** in your browser. Click **Keep Ours / Keep Theirs / Revert to Base** on each conflict, inspect the **Full Merged Preview**, and click **Finalize & Export `.mscz`** to generate `demo-merged-duet.mscz` you can open directly in MuseScore Studio 4.

## CLI Workflow (Git + GitHub)

```powershell
# 1. Track a MuseScore file in a Git repository (unpacks into <name>.msvcs/)
msvcs save my-piece.mscz -m "Initial draft"

# 2. View semantic musical diff between branches or commits
msvcs diff my-piece.mscz main feat/cello-part

# 3. 3-way semantic merge (auto-merges cleanly or opens the Visual Conflict Resolver UI)
msvcs merge my-piece.mscz feat/cello-part

# 4. Repack tracked XML back into .mscz after git pull / git checkout
msvcs pack my-piece.msvcs my-piece.mscz
```

## Roadmap

- [ ] `<eid>`-based measure alignment for mid-score measure insertions and deletions
- [ ] Audio playback preview (MIDI/MP3 via MuseScore CLI) inside conflict cards
- [ ] Automatic spanner/tie repair across resolved measure boundaries
- [ ] Full MuseScore 4 QML plugin integration with one-click Pull/Commit/Merge via local daemon
