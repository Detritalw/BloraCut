import test from 'node:test';
import assert from 'node:assert/strict';
import { withProjectStore } from './helpers/project-store.js';

test('proposal rejection does not edit timeline; accepted proposal applies atomically and can be undone', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal' });
    const added = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const trackId = added.project.timeline.tracks[0].trackId;
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const withClip = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 });
    const clipId = withClip.project.timeline.tracks[0].clips[0].clipId;
    const proposal = await store.createProposal(project.projectId, 'shorten', withClip.project.revision, [{ op: 'clip.move', clipId, timelineStartSec: 2 }]);
    const rejected = await store.decideProposal(project.projectId, proposal.proposalId, 'reject', () => null);
    assert.equal(rejected.project.revision, 2);
    const secondProposal = await store.createProposal(project.projectId, 'move', 2, [{ op: 'clip.move', clipId, timelineStartSec: 2 }]);
    const accepted = await store.decideProposal(project.projectId, secondProposal.proposalId, 'accept', () => null);
    assert.equal(accepted.error, undefined);
    assert.equal(accepted.project.revision, 3);
    assert.equal((await store.undo(project.projectId, 3)).project.revision, 4);
  });
});

test('stale proposal and invalid proposal operation do not change the timeline', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal' });
    await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const proposal = await store.createProposal(project.projectId, 'stale', 1, [{ op: 'track.add', kind: 'video' }]);
    await store.applyOperation(project.projectId, 1, { op: 'track.add', kind: 'audio' });
    const before = store.get(project.projectId);
    const stale = await store.decideProposal(project.projectId, proposal.proposalId, 'accept', () => null);
    assert.equal(stale.stale, true);
    assert.equal(stale.proposal.status, 'stale');
    assert.equal(store.get(project.projectId).revision, before.revision);
    const invalid = await store.createProposal(project.projectId, 'invalid', before.revision, [{ op: 'clip.move', clipId: 'missing', timelineStartSec: 0 }]);
    const rejected = await store.decideProposal(project.projectId, invalid.proposalId, 'accept', () => 'missing');
    assert.equal(rejected.error, 'INVALID_OPERATION');
    assert.deepEqual(store.get(project.projectId).timeline, before.timeline);
  });
});
