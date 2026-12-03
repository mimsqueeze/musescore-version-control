import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { packMscz, unpackScore } from '@musescore-vcs/core';
import { WorkspaceManager, runGit } from './workspace.js';
import { ScoreWatcherManager } from './watcher.js';
import { prepareConvergentMerge, quickPublishSingleBranch } from './merge-engine.js';

function makeTestMscx(violinPitch: number, celloPitch: number | null, eidSuffix = '1'): string {
  const celloVoice =
    celloPitch === null
      ? '<Rest><durationType>measure</durationType><duration>4/4</duration></Rest>'
      : `<Chord><eid>c_${eidSuffix}</eid><durationType>whole</durationType><Note><eid>cn_${eidSuffix}</eid><pitch>${celloPitch}</pitch><tpc>14</tpc></Note></Chord>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.70">
  <Score>
    <Division>480</Division>
    <metaTag name="workTitle">Sync Quartet</metaTag>
    <Part>
      <Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>
      <trackName>Violin</trackName>
    </Part>
    <Part>
      <Staff id="2"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>
      <trackName>Violoncello</trackName>
    </Part>
    <Staff id="1">
      <Measure>
        <voice>
          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>
          <Chord><eid>v_${eidSuffix}</eid><durationType>whole</durationType><Note><eid>vn_${eidSuffix}</eid><pitch>${violinPitch}</pitch><tpc>14</tpc></Note></Chord>
        </voice>
      </Measure>
    </Staff>
    <Staff id="2">
      <Measure>
        <voice>
          <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>
          ${celloVoice}
        </voice>
      </Measure>
    </Staff>
  </Score>
</museScore>`;
}

async function writeMscz(filePath: string, mscx: string, ephemeralNoise?: string): Promise<void> {
  const bytes = packMscz(
    {
      scoreFilename: 'score.mscx',
      mscx,
      auxiliaryFiles: {},
      ephemeralFiles: ephemeralNoise
        ? { 'viewsettings.json': new TextEncoder().encode(ephemeralNoise) }
        : {},
    },
    { includeEphemeral: Boolean(ephemeralNoise) }
  );
  await fs.writeFile(filePath, bytes);
}

const tempRoots: string[] = [];

afterEach(async () => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Strict Convergent Git Sync & Multi-Branch Hub Engine', () => {
  it('supports create, no-op save filtering, Quick Publish, 2-branch convergent merge, Bob sync, and draft discard', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'msvcs-sync-test-'));
    tempRoots.push(root);

    const bareOrigin = path.join(root, 'origin.git');
    await fs.mkdir(bareOrigin, { recursive: true });
    await runGit(bareOrigin, ['init', '--bare', '-b', 'main']);

    const initialScorePath = path.join(root, 'sync-quartet.mscz');
    await writeMscz(initialScorePath, makeTestMscx(60, null, '1'));

    const aliceWs = new WorkspaceManager({
      configPath: path.join(root, 'alice-cfg.json'),
      workspaceDir: path.join(root, 'alice-home'),
      username: 'alice',
      skipGhCheck: true,
    });
    const bobWs = new WorkspaceManager({
      configPath: path.join(root, 'bob-cfg.json'),
      workspaceDir: path.join(root, 'bob-home'),
      username: 'bob',
      skipGhCheck: true,
    });

    const aliceWatcher = new ScoreWatcherManager(aliceWs, 50);
    const bobWatcher = new ScoreWatcherManager(bobWs, 50);

    // 1. Alice creates project & pushes initial main to bare origin
    const aliceProj = await aliceWs.createProject({
      name: 'Sync Quartet',
      sourceMsczPath: initialScorePath,
      remoteUrl: bareOrigin,
    });
    const aliceMscz = path.join(aliceProj.repoPath, aliceProj.scoreFilename);

    // 2. Saving with ONLY <eid> / viewsettings.json churn must be skipped (0 commits)
    await writeMscz(aliceMscz, makeTestMscx(60, null, '999'), '{"zoom":1.5}');
    const noopRes = await aliceWatcher.processSave(aliceProj.id);
    expect(noopRes.committed).toBe(false);

    // 3. Alice makes a real musical edit (pitch 60 -> 62) -> auto-commits & pushes work/alice
    await writeMscz(aliceMscz, makeTestMscx(62, null, '2'));
    const save1 = await aliceWatcher.processSave(aliceProj.id);
    expect(save1.committed).toBe(true);
    expect(save1.pushed).toBe(true);

    const detailsBeforeQuick = await aliceWs.getProjectDetails(aliceProj.id);
    expect(detailsBeforeQuick.activeBranches).toHaveLength(1);
    expect(detailsBeforeQuick.canQuickPublish).toBe(true);

    // 4. Quick Publish single branch -> advances origin/main cleanly
    const pub1 = await quickPublishSingleBranch({
      workspace: aliceWs,
      watcher: aliceWatcher,
      projectId: aliceProj.id,
    });
    expect(pub1.publishedBranch).toBe('work/alice');

    const afterQuick = await aliceWs.getProjectDetails(aliceProj.id);
    expect(afterQuick.activeBranches).toHaveLength(0);

    // 5. Bob joins the shared repo -> starts on updated main (pitch 62)
    const bobProj = await bobWs.joinProject({ repoUrl: bareOrigin, name: 'Sync Quartet' });
    const bobMscz = path.join(bobProj.repoPath, bobProj.scoreFilename);
    const bobInitialXml = unpackScore(new Uint8Array(await fs.readFile(bobMscz))).mscx;
    expect(bobInitialXml).toContain('<pitch>62</pitch>');

    // 6. Concurrent edits: Alice sets Violin=64; Bob sets Violin=67 and Cello=48
    await writeMscz(aliceMscz, makeTestMscx(64, null, '3'));
    await aliceWatcher.processSave(aliceProj.id);

    await writeMscz(bobMscz, makeTestMscx(67, 48, '4'));
    await bobWatcher.processSave(bobProj.id);

    const detailsConvergent = await aliceWs.getProjectDetails(aliceProj.id);
    expect(detailsConvergent.activeBranches).toHaveLength(2);
    expect(detailsConvergent.canQuickPublish).toBe(false);

    // Strict lock: Quick Publish must reject when > 1 active branch exists
    await expect(
      quickPublishSingleBranch({
        workspace: aliceWs,
        watcher: aliceWatcher,
        projectId: aliceProj.id,
      })
    ).rejects.toThrow(/Quick Publish requires exactly 1 active branch/);

    // 7. Convergent 2-branch visual merge into main (pick Alice Violin=64 + Bob Cello=48)
    const session = await prepareConvergentMerge({
      workspace: aliceWs,
      watcher: aliceWatcher,
      projectId: aliceProj.id,
      museScoreBin: null,
    });
    const state = session.getState();
    expect(state.branches).toHaveLength(2);
    expect(state.conflicts).toHaveLength(2);

    const violinConflict = state.conflicts.find((c) => c.staffId === '1')!;
    const celloConflict = state.conflicts.find((c) => c.staffId === '2')!;
    expect(violinConflict.options).toHaveLength(3); // Alice, Bob, Base(Main)
    expect(celloConflict.options).toHaveLength(2); // Bob, Base(Main)

    session.applyResolutions({
      [violinConflict.id]: 'branch:work/alice',
      [celloConflict.id]: 'branch:work/bob',
    });
    const finalized = await session.finalize();
    expect(finalized.ok).toBe(true);

    // Alice's local .mscz and origin/main both contain Violin=64 + Cello=48
    const aliceMergedXml = unpackScore(new Uint8Array(await fs.readFile(aliceMscz))).mscx;
    expect(aliceMergedXml).toContain('<pitch>64</pitch>');
    expect(aliceMergedXml).toContain('<pitch>48</pitch>');

    // 8. Bob syncs -> automatically resets work/bob to new main and updates his local .mscz
    const bobSynced = await bobWs.syncProject(bobProj.id);
    expect(bobSynced.updatedMain).toBe(true);
    const bobAfterXml = unpackScore(new Uint8Array(await fs.readFile(bobMscz))).mscx;
    expect(bobAfterXml).toContain('<pitch>64</pitch>');
    expect(bobAfterXml).toContain('<pitch>48</pitch>');

    const bobDetailsAfter = await bobWs.getProjectDetails(bobProj.id);
    expect(bobDetailsAfter.activeBranches).toHaveLength(0);

    // 9. Named draft creation & Discard Branch removes local + remote branch cleanly
    const draft = await aliceWs.createNamedDraft(aliceProj.id, 'alt-ending');
    expect(draft.branchName).toBe('draft/alice/alt-ending');
    await writeMscz(aliceMscz, makeTestMscx(69, 48, '5'));
    await aliceWatcher.processSave(aliceProj.id);
    expect((await aliceWs.getProjectDetails(aliceProj.id)).activeBranches).toHaveLength(1);

    await aliceWs.discardBranch(aliceProj.id, 'draft/alice/alt-ending');
    const afterDiscard = await aliceWs.getProjectDetails(aliceProj.id);
    expect(afterDiscard.activeBranches).toHaveLength(0);
    expect(afterDiscard.currentBranch).toBe('work/alice');
  }, 30000);
});
