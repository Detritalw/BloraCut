import { addImportedAssetRecord, addRegisteredAsset, removeAssetRecord } from './asset-record.js';

export function createAssetOperations({ getProject, getState, mutate, clone, removeAssetTransaction }) {
  return {
    addAsset(projectId, input) {
      return mutate(() => {
        const project = getProject(projectId);
        return project ? addRegisteredAsset(project, input) : null;
      });
    },
    addImportedAsset(projectId, media) {
      return mutate(() => {
        const project = getProject(projectId);
        return project ? addImportedAssetRecord(project, media) : null;
      });
    },
    removeAsset(projectId, assetId) {
      return removeAssetTransaction(projectId, assetId);
    },
    findAsset(assetId) {
      for (const project of getState().projects) {
        const asset = project.assets.find((item) => item.assetId === assetId);
        if (asset) return { projectId: project.projectId, asset: clone(asset) };
      }
      return null;
    },
  };
}
