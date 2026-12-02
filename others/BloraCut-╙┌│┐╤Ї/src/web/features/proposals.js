import { createProposalReviewController } from '../review/proposal-controller.js';

export function mountProposalPanel({ api, getProject, setProject, mutateProject, report, openProject }) {
  return createProposalReviewController({ api, getProject, setProject, mutateProject, report, openProject });
}
