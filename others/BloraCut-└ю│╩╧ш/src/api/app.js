import { createServer } from 'node:http';
import { createProjectStore } from '../core/projects.js';
import { createMediaService } from '../core/media.js';
import { createJobRunner } from '../application/job-runner.js';
import { createJobWorkers } from '../application/job-workers/registry.js';
import { createJobWorkflow } from '../application/job-workflow.js';
import { createAnalyzer } from '../core/analyzer.js';
import { createRenderer } from '../core/renderer.js';
import { createLogger } from '../core/logger.js';
import { createApiRouter } from './router.js';
import { createRequestHandler } from './request-handler.js';

export function createApp({ projects = createProjectStore(), media = createMediaService(), renderer = createRenderer(), analyzer = createAnalyzer(), logger = createLogger({ level: 'error' }) } = {}) {
  const workers = createJobWorkers({ analyzer, renderer });
  const jobRunner = createJobRunner({ projects, workers, logger });
  const jobWorkflow = createJobWorkflow({ projects, jobRunner });
  const routeRequest = createApiRouter({ projects, media, renderer, jobRunner, jobWorkflow });
  const handleRequest = createRequestHandler({ routeRequest, logger });
  const server = createServer(handleRequest);
  server.store = projects;
  server.media = media;
  server.jobRunner = jobRunner;
  server.once('close', () => jobRunner.close());
  return server;
}
