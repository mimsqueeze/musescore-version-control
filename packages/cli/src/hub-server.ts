import http from 'node:http';
import {
  readJsonBody,
  sendJson,
  startAppServer,
  type HubApiHandler,
  type HubRouteContext,
} from './server.js';
import { WorkspaceManager, type ProjectDetails } from './workspace.js';
import { ScoreWatcherManager } from './watcher.js';
import { prepareConvergentMerge, quickPublishSingleBranch } from './merge-engine.js';

function formatDetailsPayload(details: ProjectDetails, watcher: ScoreWatcherManager) {
  return {
    id: details.entry.id,
    name: details.entry.name,
    scoreFilename: details.entry.scoreFilename,
    repoPath: details.entry.repoPath,
    remoteUrl: details.entry.remoteUrl,
    currentBranch: details.currentBranch,
    watching: watcher.isWatching(details.entry.id),
    syncStatus: watcher.getStatus(details.entry.id),
    activeUnmergedCount: details.activeBranches.length,
    hasMainUpdate: details.hasMainUpdate,
    mainHeadHash: details.mainHeadHash,
    activeBranches: details.activeBranches,
    allBranches: details.allBranches,
    canQuickPublish: details.canQuickPublish,
    quickPublishBranch: details.quickPublishBranch,
    mainHistory: details.mainHistory,
  };
}

export async function startHubServer(
  port = 4173,
  workspaceOptions?: ConstructorParameters<typeof WorkspaceManager>[0]
): Promise<{
  server: http.Server;
  url: string;
  workspace: WorkspaceManager;
  watcher: ScoreWatcherManager;
}> {
  const workspace = new WorkspaceManager(workspaceOptions);
  const watcher = new ScoreWatcherManager(workspace);

  // Start watching all already-registered projects so Ctrl+S works immediately
  const existingProjects = await workspace.listProjects();
  for (const p of existingProjects) {
    await watcher.startWatching(p.id).catch(() => {});
  }

  const handleHubApi: HubApiHandler = async (req, res, reqUrl, ctx: HubRouteContext) => {
    const pathname = reqUrl.pathname;
    const method = req.method ?? 'GET';

    // GET /api/hub/status
    if (pathname === '/api/hub/status' && method === 'GET') {
      const identity = await workspace.getIdentity();
      const cfg = await workspace.loadConfig();
      const projects = await workspace.listProjects();

      const summaries = await Promise.all(
        projects.map(async (p) => {
          try {
            const d = await workspace.getProjectDetails(p.id, true);
            return {
              id: p.id,
              name: p.name,
              scoreFilename: p.scoreFilename,
              repoPath: p.repoPath,
              remoteUrl: p.remoteUrl,
              currentBranch: d.currentBranch,
              watching: watcher.isWatching(p.id),
              syncStatus: watcher.getStatus(p.id),
              activeUnmergedCount: d.activeBranches.length,
              hasMainUpdate: d.hasMainUpdate,
            };
          } catch {
            return {
              id: p.id,
              name: p.name,
              scoreFilename: p.scoreFilename,
              repoPath: p.repoPath,
              remoteUrl: p.remoteUrl,
              currentBranch: 'unknown',
              watching: watcher.isWatching(p.id),
              syncStatus: watcher.getStatus(p.id),
              activeUnmergedCount: 0,
              hasMainUpdate: false,
            };
          }
        })
      );

      sendJson(res, 200, {
        username: identity.username,
        ghAuthenticated: identity.ghAuthenticated,
        museScoreAvailable: Boolean(ctx.museScoreBin),
        workspaceDir: cfg.workspaceDir,
        projects: summaries,
      });
      return true;
    }

    // POST /api/hub/projects/create
    if (pathname === '/api/hub/projects/create' && method === 'POST') {
      const body = (await readJsonBody(req)) as {
        name?: string;
        sourceMsczPath?: string;
        createGitHubRepo?: boolean;
        visibility?: 'private' | 'public';
      };
      if (!body.name?.trim() || !body.sourceMsczPath?.trim()) {
        sendJson(res, 400, { error: 'Project name and source .mscz path are required.' });
        return true;
      }
      const entry = await workspace.createProject({
        name: body.name,
        sourceMsczPath: body.sourceMsczPath.replace(/^["']|["']$/g, '').trim(),
        createGitHubRepo: Boolean(body.createGitHubRepo),
        visibility: body.visibility === 'public' ? 'public' : 'private',
      });
      await watcher.startWatching(entry.id).catch(() => {});
      const details = await workspace.getProjectDetails(entry.id, true);
      sendJson(res, 200, formatDetailsPayload(details, watcher));
      return true;
    }

    // POST /api/hub/projects/join
    if (pathname === '/api/hub/projects/join' && method === 'POST') {
      const body = (await readJsonBody(req)) as { repoUrl?: string; name?: string };
      if (!body.repoUrl?.trim()) {
        sendJson(res, 400, { error: 'Repository URL is required.' });
        return true;
      }
      const entry = await workspace.joinProject({
        repoUrl: body.repoUrl.trim(),
        name: body.name?.trim(),
      });
      await watcher.startWatching(entry.id).catch(() => {});
      const details = await workspace.getProjectDetails(entry.id, true);
      sendJson(res, 200, formatDetailsPayload(details, watcher));
      return true;
    }

    // POST /api/hub/merge/close
    if (pathname === '/api/hub/merge/close' && method === 'POST') {
      ctx.setActiveSession(null);
      sendJson(res, 200, { ok: true });
      return true;
    }

    // Project-scoped routes: /api/hub/projects/:id[/action]
    const match = pathname.match(/^\/api\/hub\/projects\/([^/]+)(?:\/(.+))?$/);
    if (!match) return false;

    const projectId = decodeURIComponent(match[1]);
    const action = match[2] ?? '';

    if (action === '' && method === 'GET') {
      const shouldFetch = reqUrl.searchParams.get('fetch') === '1';
      const details = await workspace.getProjectDetails(projectId, !shouldFetch);
      sendJson(res, 200, formatDetailsPayload(details, watcher));
      return true;
    }

    if (action === '' && method === 'DELETE') {
      watcher.stopWatching(projectId);
      await workspace.removeProject(projectId);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (action === 'sync' && method === 'POST') {
      watcher.pause(projectId);
      try {
        const synced = await workspace.syncProject(projectId);
        const details = await workspace.getProjectDetails(projectId, true);
        sendJson(res, 200, {
          ok: true,
          updatedMain: synced.updatedMain,
          details: formatDetailsPayload(details, watcher),
        });
      } finally {
        watcher.resume(projectId, 1500);
      }
      return true;
    }

    if (action === 'save-now' && method === 'POST') {
      const saveRes = await watcher.processSave(projectId);
      const details = await workspace.getProjectDetails(projectId, true);
      sendJson(res, 200, {
        ...saveRes,
        details: formatDetailsPayload(details, watcher),
      });
      return true;
    }

    if (action === 'open' && method === 'POST') {
      watcher.pause(projectId);
      try {
        const opened = await workspace.openInMuseScore(projectId);
        await watcher.startWatching(projectId);
        sendJson(res, 200, { ok: true, ...opened });
      } finally {
        watcher.resume(projectId, 1500);
      }
      return true;
    }

    if (action === 'draft' && method === 'POST') {
      const body = (await readJsonBody(req)) as { slug?: string };
      if (!body.slug?.trim()) {
        sendJson(res, 400, { error: 'Draft name is required.' });
        return true;
      }
      watcher.pause(projectId);
      try {
        const created = await workspace.createNamedDraft(projectId, body.slug);
        const details = await workspace.getProjectDetails(projectId, true);
        sendJson(res, 200, {
          ok: true,
          ...created,
          details: formatDetailsPayload(details, watcher),
        });
      } finally {
        watcher.resume(projectId, 1500);
      }
      return true;
    }

    if (action === 'switch-branch' && method === 'POST') {
      const body = (await readJsonBody(req)) as { branchName?: string };
      if (!body.branchName?.trim()) {
        sendJson(res, 400, { error: 'branchName is required.' });
        return true;
      }
      watcher.pause(projectId);
      try {
        const switched = await workspace.switchBranch(projectId, body.branchName.trim());
        const details = await workspace.getProjectDetails(projectId, true);
        sendJson(res, 200, {
          ok: true,
          ...switched,
          details: formatDetailsPayload(details, watcher),
        });
      } finally {
        watcher.resume(projectId, 1500);
      }
      return true;
    }

    if (action === 'discard-branch' && method === 'POST') {
      const body = (await readJsonBody(req)) as { branchName?: string };
      if (!body.branchName?.trim()) {
        sendJson(res, 400, { error: 'branchName is required.' });
        return true;
      }
      watcher.pause(projectId);
      try {
        const resDiscard = await workspace.discardBranch(projectId, body.branchName.trim());
        const details = await workspace.getProjectDetails(projectId, true);
        sendJson(res, 200, {
          ok: true,
          ...resDiscard,
          details: formatDetailsPayload(details, watcher),
        });
      } finally {
        watcher.resume(projectId, 1500);
      }
      return true;
    }

    if (action === 'quick-publish' && method === 'POST') {
      const pub = await quickPublishSingleBranch({ workspace, watcher, projectId });
      const details = await workspace.getProjectDetails(projectId, true);
      sendJson(res, 200, {
        ok: true,
        ...pub,
        details: formatDetailsPayload(details, watcher),
      });
      return true;
    }

    if (action === 'merge/start' && method === 'POST') {
      const controller = await prepareConvergentMerge({
        workspace,
        watcher,
        projectId,
        museScoreBin: ctx.museScoreBin,
      });
      ctx.setActiveSession(controller);
      sendJson(res, 200, {
        ok: true,
        sessionId: controller.sessionId,
        conflictCount: controller.initialAnalysis.conflicts.length,
        branchCount: controller.config.branches.length,
      });
      return true;
    }

    return false;
  };

  const { server, url } = await startAppServer({
    port,
    hubMode: true,
    handleHubApi,
  });

  server.on('close', () => {
    watcher.stopAll();
  });

  return { server, url, workspace, watcher };
}
