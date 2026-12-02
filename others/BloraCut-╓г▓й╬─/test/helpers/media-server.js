import path from 'node:path';
import { createMediaService } from '../../src/core/media.js';
import { withApp } from './app.js';

export async function withMediaServer({ directory, maxBytes = 100_000_000 }, run) {
  let project;
  let media;
  await withApp(async (base, context) => {
    await run({ ...context, project, media, base });
  }, {
    setup: async ({ directory: appDirectory, projects }) => {
      project = await projects.create({ name: 'media test' });
      media = createMediaService({ root: path.join(appDirectory, 'media'), maxBytes });
      return { services: { media } };
    },
  });
}
