export function createAssetUploadController({ getProject, openProject, previewAsset, report, upload = globalThis.fetch?.bind(globalThis), onState = () => {}, maxBytes = 100 * 1024 * 1024 }) {
  let uploading = false;

  async function uploadFile(file) {
    const project = getProject();
    if (!project || !file) return null;
    if (uploading) {
      report(new Error('正在上传另一个文件，请稍候。'));
      return null;
    }
    if (file.size > maxBytes) {
      report(new Error('单个文件不能超过 100 MiB。'));
      return null;
    }
    uploading = true;
    onState('uploading');
    try {
      let response;
      try {
        response = await upload(`/api/projects/${encodeURIComponent(project.projectId)}/assets/upload`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) },
          body: file,
        });
      } catch {
        throw new Error('上传中断：无法连接本机服务或网络传输失败，请重试。');
      }
      let body = null;
      try { body = await response.json(); } catch {}
      if (!response.ok) throw new Error(body?.error?.message ?? `上传失败（HTTP ${response.status}）`);
      if (!body?.asset?.assetId) throw new Error('服务返回了无效的素材响应。');
      if (getProject()?.projectId !== project.projectId) return body.asset;
      await openProject(project.projectId);
      previewAsset(body.asset.assetId);
      return body.asset;
    } catch (error) {
      report(error);
      return null;
    } finally {
      uploading = false;
      onState('idle');
    }
  }

  return { uploadFile, isUploading: () => uploading };
}
