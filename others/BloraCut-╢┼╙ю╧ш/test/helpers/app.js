import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/api/app.js';
import { createProjectStore } from '../../src/core/projects.js';

export async function withApp(run, { analyzer, media, logger, setup } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-api-test-'));
  let app;
  try {
    const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
    await projects.ready();
    const setupContext = await setup?.({ directory, projects }) ?? {};
    app = createApp({ projects, ...(analyzer ? { analyzer } : {}), ...(media ? { media } : {}), ...(logger ? { logger } : {}), ...setupContext.services });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    await run(`http://127.0.0.1:${app.address().port}`, { projects, app, directory, ...setupContext });
  } finally {
    if (app?.listening) await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
}

export function post(base, pathname, body) {
  return fetch(`${base}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
