import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp, post } from './helpers/app.js';

test('proposal must be explicitly accepted and stale proposals never overwrite current edits', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'review' })).json();
    await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 8 });
    let current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } })).json()).project;
    current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId: current.timeline.tracks[0].trackId, assetId: current.assets[0].assetId, sourceInSec: 0, sourceOutSec: 8 } })).json()).project;
    const proposalResponse = await post(base, `/api/projects/${project.projectId}/proposals`, { prompt: 'shorten', baseRevision: current.revision });
    assert.equal(proposalResponse.status, 201);
    const { proposal } = await proposalResponse.json();
    assert.equal(proposal.source, 'deterministic-demo');
    assert.equal((await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project.revision, 2);
    const accepted = await post(base, `/api/projects/${project.projectId}/proposals/${proposal.proposalId}/accept`, {});
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).project.revision, 3);
  });
});

test('rejecting an outdated proposal leaves the current revision untouched', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'reject stale' })).json();
    await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 8 });
    let current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } })).json()).project;
    current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId: current.timeline.tracks[0].trackId, assetId: current.assets[0].assetId, sourceInSec: 0, sourceOutSec: 8 } })).json()).project;
    const { proposal } = await (await post(base, `/api/projects/${project.projectId}/proposals`, { prompt: 'shorten', baseRevision: 2 })).json();
    await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 2, operation: { op: 'clip.move', clipId: current.timeline.tracks[0].clips[0].clipId, timelineStartSec: 1 } });
    const rejected = await post(base, `/api/projects/${project.projectId}/proposals/${proposal.proposalId}/reject`, {});
    assert.equal(rejected.status, 200);
    assert.equal((await rejected.json()).proposal.status, 'rejected');
    assert.equal((await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project.revision, 3);
  });
});
