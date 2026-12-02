import test from 'node:test';
import assert from 'node:assert/strict';
import { decideProposalRecord } from '../src/core/projects/proposals.js';
import { withProjectStore } from './helpers/project-store.js';

test('proposal rejection does not edit timeline; accepted proposal applies atomically and can be undone', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal' });
    const added = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const trackId = added.project.timeline.tracks[0].trackId;
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const withClip = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 });
    const clipId = withClip.project.timeline.tracks[0].clips[0].clipId;
    const proposal = await store.createProposal(project.projectId, 'shorten', withClip.project.revision, [{ op: 'clip.trim', clipId, sourceInSec: 0, sourceOutSec: 7 }]);
    const rejected = await store.decideProposal(project.projectId, proposal.proposalId, 'reject', () => null);
    assert.equal(rejected.project.revision, 2);
    const secondProposal = await store.createProposal(project.projectId, 'shorten', 2, [{ op: 'clip.trim', clipId, sourceInSec: 0, sourceOutSec: 6 }]);
    const accepted = await store.decideProposal(project.projectId, secondProposal.proposalId, 'accept', () => null);
    assert.equal(accepted.error, undefined);
    assert.equal(accepted.project.revision, 3);
    assert.equal(accepted.project.timeline.tracks[0].clips[0].sourceOutSec, 6);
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
    assert.equal(store.get(project.projectId).auditLog.at(-1).type, 'proposal.stale');
    assert.equal(store.get(project.projectId).auditLog.at(-1).revision, before.revision);
    const invalid = await store.createProposal(project.projectId, 'invalid', before.revision, [{ op: 'clip.move', clipId: 'missing', timelineStartSec: 0 }]);
    const rejected = await store.decideProposal(project.projectId, invalid.proposalId, 'accept', () => 'missing');
    assert.equal(rejected.error, 'INVALID_OPERATION');
    assert.deepEqual(store.get(project.projectId).timeline, before.timeline);
  });
});

test('proposal creation and acceptance reject empty, duplicate or unvalidated operations atomically', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal validation' });
    const withTrack = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const trackId = withTrack.project.timeline.tracks[0].trackId;
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const withClip = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId, sourceOutSec: 8 });
    const clipId = withClip.project.timeline.tracks[0].clips[0].clipId;

    const empty = await store.createProposal(project.projectId, 'empty', 2, []);
    assert.equal(empty.error, 'INVALID_PROPOSAL');
    const validOperation = { op: 'clip.trim', clipId, sourceInSec: 0, sourceOutSec: 6 };
    const duplicate = await store.createProposal(project.projectId, 'duplicate', 2, [validOperation, validOperation]);
    const before = store.get(project.projectId);
    const duplicateResult = await store.decideProposal(project.projectId, duplicate.proposalId, 'accept', () => null);
    assert.equal(duplicateResult.error, 'INVALID_OPERATION');
    assert.deepEqual(store.get(project.projectId), before);

    const missingValidator = await store.createProposal(project.projectId, 'unvalidated', 2, [validOperation]);
    const beforeUnvalidatedAccept = store.get(project.projectId);
    const rejected = await store.decideProposal(project.projectId, missingValidator.proposalId, 'accept');
    assert.equal(rejected.error, 'INVALID_PROPOSAL');
    assert.deepEqual(store.get(project.projectId), beforeUnvalidatedAccept);
  });
});

test('proposal validator exceptions return a domain error without mutating project state', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal validator exception' });
    const trackResult = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const withClip = await store.applyOperation(project.projectId, 1, {
      op: 'clip.add', trackId: trackResult.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceOutSec: 8,
    });
    const clipId = withClip.project.timeline.tracks[0].clips[0].clipId;
    const operations = [
      { op: 'clip.trim', clipId, sourceInSec: 0, sourceOutSec: 6 },
      { op: 'clip.trim', clipId: 'another-clip', sourceInSec: 0, sourceOutSec: 6 },
    ];
    const proposal = await store.createProposal(project.projectId, 'validate safely', 2, operations);
    const before = store.get(project.projectId);
    let validationCount = 0;

    const result = await store.decideProposal(project.projectId, proposal.proposalId, 'accept', () => {
      validationCount += 1;
      if (validationCount === 2) throw new Error('validator failed');
      return null;
    });

    assert.equal(result.error, 'INVALID_OPERATION');
    assert.deepEqual(store.get(project.projectId), before);
  });
});

test('proposal core enforces trim whitelist and original clip range', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'proposal core validation' });
    const track = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const clipResult = await store.applyOperation(project.projectId, 1, {
      op: 'clip.add', trackId: track.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceInSec: 1, sourceOutSec: 7,
    });
    const clipId = clipResult.project.timeline.tracks[0].clips[0].clipId;
    for (const operation of [
      { op: 'track.add', kind: 'video', clipId, sourceInSec: 1, sourceOutSec: 6 },
      { op: 'clip.trim', clipId, sourceInSec: 0, sourceOutSec: 6 },
      { op: 'clip.trim', clipId, sourceInSec: 1, sourceOutSec: 8 },
    ]) {
      const proposal = await store.createProposal(project.projectId, 'unsafe trim', 2, [operation]);
      const before = store.get(project.projectId);
      const result = await store.decideProposal(project.projectId, proposal.proposalId, 'accept', () => null);
      assert.equal(result.error, 'INVALID_OPERATION');
      assert.deepEqual(store.get(project.projectId), before);
    }
  });
});

test('proposal acceptance rejects malformed timeline snapshots atomically', () => {
  const project = {
    projectId: 'prj_snapshot',
    revision: 1,
    timeline: { tracks: [{ trackId: 'trk_bad', kind: 'other', clips: [] }] },
    history: [],
    redoStack: [],
    proposals: [{ proposalId: 'prop_one', baseRevision: 1, status: 'pending', operations: [{ op: 'clip.trim', clipId: 'clip_one', sourceInSec: 0, sourceOutSec: 1 }] }],
    auditLog: [],
  };
  const before = structuredClone(project);

  assert.deepEqual(decideProposalRecord(project, 'prop_one', 'accept', () => null, structuredClone), { error: 'INVALID_TIMELINE_SNAPSHOT' });
  assert.deepEqual(project, before);
});
