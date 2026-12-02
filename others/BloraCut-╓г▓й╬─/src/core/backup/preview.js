import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { inspectBackup } from './inspection.js';
import { migrateProjectStore } from '../projects/persistence.js';

export async function previewBackup(options) {
  const result = await inspectBackup(options);
  if (!result.ok) return { ...result, preview: null };
  const root = path.resolve(options.bundlePath);
  const document = JSON.parse(await readFile(path.join(root, 'project-store.json'), 'utf8'));
  const state = migrateProjectStore(document).state;
  return {
    ...result,
    preview: {
      schemaVersion: state.schemaVersion,
      projects: state.projects.map((project) => ({
        projectId: project.projectId,
        name: project.name,
        revision: project.revision,
        assetCount: project.assets.length,
      })),
      assets: state.projects.flatMap((project) => project.assets.map((asset) => ({
        projectId: project.projectId,
        assetId: asset.assetId,
        displayName: asset.displayName,
        kind: asset.kind,
        hasFile: Boolean(asset.storageName),
      }))),
    },
  };
}
