import test from 'node:test';
import assert from 'node:assert/strict';
import { createProposalReviewController } from '../src/web/review/proposal-controller.js';

function harness({ decide } = {}) {
  const elements = new Map();
  const review = { hidden: true, innerHTML: '', querySelectorAll() { return this.buttons ??= ['accept', 'reject'].map((decision) => ({ dataset: { decision }, disabled: false, addEventListener(_type, handler) { this.click = handler; } })); } };
  const select = (selector) => {
    if (!elements.has(selector)) elements.set(selector, selector === '#proposalReview' ? review : { value: '', hidden: true, handlers: [], addEventListener(type, handler) { this.handlers.push([type, handler]); } });
    return elements.get(selector);
  };
  const calls = [];
  const state = { project: { projectId: 'prj_one', revision: 3 }, errors: [], opened: [] };
  const controller = createProposalReviewController({
    api: async (url, options) => {
      calls.push(url);
      if (url.endsWith('/proposals')) return { proposal: { proposalId: 'prop_one', summary: '<proposal>', baseRevision: 3, operations: [{ clipId: 'clip_one', sourceInSec: 0, sourceOutSec: 2 }] } };
      return decide(url, state);
    },
    getProject: () => state.project,
    setProject: (project) => { state.project = project; },
    mutateProject: async (task) => { state.mutated = true; return task(state.project); },
    report: (error) => state.errors.push(error),
    openProject: async (projectId) => state.opened.push(projectId),
    select,
  });
  return { controller, calls, state, select, review };
}

test('proposal accept routes through shared mutation queue and updates current project', async () => {
  const { controller, state, select, review } = harness({ decide: async () => ({ proposal: { status: 'accepted' }, project: { projectId: 'prj_one', revision: 4 } }) });
  await controller.createProposal();
  assert.equal(review.hidden, false);
  assert.match(review.innerHTML, /&lt;proposal&gt;/);
  const decision = review.querySelectorAll()[0];
  await decision.click();
  assert.equal(state.mutated, true);
  assert.equal(state.project.revision, 4);
  assert.match(review.innerHTML, /accepted/);
  assert.equal(select('#createProposal').handlers.length, 1);
});

test('stale proposal refreshes shared project without claiming it was applied', async () => {
  const { controller, state, review } = harness({ decide: async () => { const error = new Error('stale'); error.code = 'PROPOSAL_STALE'; throw error; } });
  await controller.createProposal();
  await review.querySelectorAll()[0].click();
  assert.deepEqual(state.opened, ['prj_one']);
  assert.match(review.innerHTML, /未应用任何操作/);
  assert.deepEqual(state.errors, []);
});
