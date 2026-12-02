import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp, post } from './helpers/app.js';

test('timeline edits enforce revisions, undo and expose mock Job events and cancellation', async () => {
  await withApp(async (base) => {
    const projectResponse = await post(base, '/api/projects', { name: 'Edit test' });
    const { project } = await projectResponse.json();
    const assetResponse = await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 10 });
    assert.equal(assetResponse.status, 201);
    const { asset } = await assetResponse.json();
    const addTrack = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } });
    const trackProject = (await addTrack.json()).project;
    const trackId = trackProject.timeline.tracks[0].trackId;
    const addClip = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 } });
    assert.equal((await addClip.json()).project.revision, 2);
    const stale = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'audio' } });
    assert.equal(stale.status, 409);
    const undo = await post(base, `/api/projects/${project.projectId}/undo`, { baseRevision: 2 });
    assert.equal((await undo.json()).project.timeline.tracks[0].clips.length, 0);
    const jobResponse = await post(base, '/api/jobs', { projectId: project.projectId, kind: 'probe' });
    assert.equal(jobResponse.status, 202);
    const { job } = await jobResponse.json();
    const events = await fetch(`${base}/api/jobs/${job.jobId}/events`);
    assert.match(events.headers.get('content-type'), /text\/event-stream/);
    assert.match(await events.text(), /event: snapshot/);
    const cancelResponse = await post(base, `/api/jobs/${job.jobId}/cancel`, {});
    assert.equal((await cancelResponse.json()).job.status, 'cancelled');
    const replay = await fetch(`${base}/api/jobs/${job.jobId}/events`, { headers: { 'last-event-id': '1' } });
    assert.match(await replay.text(), /event: cancelled/);
  });
});
