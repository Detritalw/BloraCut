import test from 'node:test';
import assert from 'node:assert/strict';
import { post, withApp } from './helpers/app.js';

async function setupProject(base) {
  const { project } = await (await post(base, '/api/projects', { name: 'speed color api' })).json();
  const { asset } = await (await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'clip.mp4', durationSec: 10 })).json();
  const trackResponse = await (await post(base, `/api/projects/${project.projectId}/operations`, {
    baseRevision: project.revision, operation: { op: 'track.add', kind: 'video' },
  })).json();
  const clipResponse = await (await post(base, `/api/projects/${project.projectId}/operations`, {
    baseRevision: trackResponse.project.revision,
    operation: { op: 'clip.add', trackId: trackResponse.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 },
  })).json();
  return { project: clipResponse.project, clipId: clipResponse.project.timeline.tracks[0].clips[0].clipId };
}

test('timeline API persists speed and basic color through structured operations', async () => {
  await withApp(async (base) => {
    const { project, clipId } = await setupProject(base);
    const speed = await (await post(base, `/api/projects/${project.projectId}/operations`, {
      baseRevision: project.revision, operation: { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 2 } },
    })).json();
    assert.equal(speed.project.timeline.tracks[0].clips[0].speed.rate, 2);
    const color = await (await post(base, `/api/projects/${project.projectId}/operations`, {
      baseRevision: speed.project.revision,
      operation: { op: 'effect.set', clipId, effect: { effectId: 'basic-color', type: 'basicColor', params: { brightness: 0.2, contrast: 0, saturation: 0.1, temperature: 0, sharpen: 0 } } },
    })).json();
    assert.equal(color.project.timeline.tracks[0].clips[0].effects.length, 1);
    const removed = await (await post(base, `/api/projects/${project.projectId}/operations`, {
      baseRevision: color.project.revision, operation: { op: 'effect.remove', clipId, effectId: 'basic-color' },
    })).json();
    assert.deepEqual(removed.project.timeline.tracks[0].clips[0].effects, []);
  });
});

test('timeline API rejects unsafe or out-of-range speed/color operations before mutation', async () => {
  await withApp(async (base) => {
    const { project, clipId } = await setupProject(base);
    const invalid = [
      { baseRevision: project.revision, operation: { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 9 } } },
      { baseRevision: project.revision, operation: { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 1, command: 'ffmpeg -i' } } },
      { baseRevision: project.revision, operation: { op: 'effect.set', clipId, effect: { effectId: 'basic-color', type: 'basicColor', params: { brightness: 0, command: 'x' } } } },
      { baseRevision: project.revision, operation: { op: 'effect.set', clipId, effect: { effectId: 'basic-color', type: 'blur', params: {} } } },
    ];
    for (const body of invalid) {
      const response = await post(base, `/api/projects/${project.projectId}/operations`, body);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'INVALID_OPERATION');
    }
    const current = (await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project;
    assert.equal(current.revision, project.revision);
    assert.equal(current.timeline.tracks[0].clips[0].speed.rate, 1);
    assert.deepEqual(current.timeline.tracks[0].clips[0].effects, []);
  });
});