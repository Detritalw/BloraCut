import { decodeRouteParameter } from '../http.js';

export function registerProposalRoutes({ projects, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    const proposalMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/proposals(?:\/([^/]+)\/(accept|reject))?$/);
    if (proposalMatch && request.method === 'POST' && !proposalMatch[2]) {
      const body = await readJson(request);
      if (!body || typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 500 || !Number.isSafeInteger(body.baseRevision)) return sendError(response, 400, 'INVALID_PROPOSAL_REQUEST', '需求文本或基准 revision 无效。');
      const project = projects.get(decodeRouteParameter(proposalMatch[1]));
      if (!project) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      if (project.revision !== body.baseRevision) return sendError(response, 409, 'REVISION_CONFLICT', '项目版本已变化，请刷新后再生成提案。');
      const candidate = project.timeline.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip }))).find(({ clip }) => clip.sourceOutSec !== null && clip.sourceOutSec - clip.sourceInSec > 2);
      if (!candidate) return sendError(response, 422, 'NO_DEMO_PROPOSAL', '当前时间线上没有可缩短的片段；此演示仅支持缩短首个超过 2 秒的片段。');
      const proposedOut = Math.max(candidate.clip.sourceInSec + 0.5, candidate.clip.sourceOutSec - 1);
      const proposal = await projects.createProposal(project.projectId, body.prompt.trim(), body.baseRevision, [{ op: 'clip.trim', clipId: candidate.clip.clipId, sourceInSec: candidate.clip.sourceInSec, sourceOutSec: proposedOut }]);
      return sendJson(response, 201, { proposal });
    }
    if (proposalMatch && request.method === 'POST' && proposalMatch[2]) {
      const decision = proposalMatch[3] === 'accept' ? 'accept' : 'reject';
      if (decision === 'reject') {
        const rejected = await projects.decideProposal(decodeRouteParameter(proposalMatch[1]), decodeRouteParameter(proposalMatch[2]), 'reject', () => null);
        if (rejected.error === 'NOT_FOUND') return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
        if (rejected.error === 'PROPOSAL_NOT_FOUND') return sendError(response, 404, rejected.error, '未找到该提案。');
        if (rejected.error) return sendError(response, 409, rejected.error, '提案无法拒绝。');
        return sendJson(response, 200, { proposal: rejected.proposal, project: rejected.project });
      }
      const action = await projects.decideProposal(decodeRouteParameter(proposalMatch[1]), decodeRouteParameter(proposalMatch[2]), decision, (operation, project) => {
        if (operation.op !== 'clip.trim' || typeof operation.clipId !== 'string' || !Number.isFinite(operation.sourceInSec) || !Number.isFinite(operation.sourceOutSec) || operation.sourceInSec < 0 || operation.sourceOutSec <= operation.sourceInSec) return '提案操作不在白名单或时间范围无效。';
        const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === operation.clipId);
        if (!clip || operation.sourceInSec < clip.sourceInSec || (clip.sourceOutSec !== null && operation.sourceOutSec > clip.sourceOutSec)) return '提案片段不存在或超出原片范围。';
        return null;
      });
      if (action.error === 'NOT_FOUND') return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      if (action.error === 'PROPOSAL_NOT_FOUND') return sendError(response, 404, action.error, '未找到该提案。');
      if (action.stale) return sendJson(response, 409, { error: { code: 'PROPOSAL_STALE', message: '提案基于旧 revision，未应用任何操作。' }, proposal: action.proposal });
      if (action.error) return sendError(response, 409, action.error, '提案无法应用。', action.details);
      return sendJson(response, 200, { proposal: action.proposal, project: action.project });
    }
    return false;
  };
}
