import { readJson, sendError, sendJson } from './http.js';
import { registerPrototypeRoute } from './routes/prototypes.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerTimelineRoutes } from './routes/timeline.js';
import { registerAdvisoryRoutes } from './routes/advisories.js';
import { registerProposalRoutes } from './routes/proposals.js';
import { registerAssetRoutes } from './routes/assets.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerRenderResultRoutes } from './routes/render-results.js';
import { registerJobRoutes } from './routes/jobs.js';
import { registerWebAssetRoutes } from './routes/web-assets.js';
import { checkRuntimeDependencies } from '../application/dependency-health.js';
import { API_ROUTE_ORDER } from './route-order.js';

export function createApiRouter({ projects, media, renderer, jobRunner, jobWorkflow, checkDependencies = checkRuntimeDependencies }) {
  const routeGroups = {
    prototype: registerPrototypeRoute({ readJson, sendJson, sendError }),
    job: registerJobRoutes({ projects, jobRunner, jobWorkflow, readJson, sendJson, sendError }),
    renderResult: registerRenderResultRoutes({ projects, renderer, sendError }),
    media: registerMediaRoutes({ projects, media, sendError }),
    asset: registerAssetRoutes({ projects, media, readJson, sendJson, sendError }),
    advisory: registerAdvisoryRoutes({ projects, sendJson, sendError }),
    proposal: registerProposalRoutes({ projects, readJson, sendJson, sendError }),
    project: registerProjectRoutes({ projects, readJson, sendJson, sendError }),
    timeline: registerTimelineRoutes({ projects, readJson, sendJson, sendError }),
    webAsset: registerWebAssetRoutes({ sendJson }),
  };

  return async function routeRequest(request, response, url) {
    for (const routeName of API_ROUTE_ORDER) {
      if (routeName === 'health') {
        if (request.method === 'GET' && url.pathname === '/api/health') {
          const health = await checkDependencies();
          return sendJson(response, health.statusCode, health.body);
        }
        continue;
      }
      const handled = await routeGroups[routeName](request, response, url);
      if (handled !== false) return handled;
    }
    return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: '未找到请求的资源。' } });
  };
}
