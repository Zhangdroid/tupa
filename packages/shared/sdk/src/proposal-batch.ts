import {
  proposalPreview,
  proposalReviewInput,
  type ProposalPreview,
  type ProposalReviewInput,
} from '@tupa/schemas/proposal-batch';

export type {
  ProposalPreviewInput,
  ProposalPreview,
  ProposalReviewInput,
  ProposalReview,
} from '@tupa/schemas/proposal-batch';

// Call only after displaying the preview. A missing decision always means
// skip, never implicit consent. The server independently rechecks every item.
export function prepareProposalReview(
  preview: ProposalPreview,
  decisions: ReadonlyArray<Pick<ProposalReviewInput['items'][number], 'id' | 'action'>>,
): ProposalReviewInput {
  const { items } = proposalPreview.parse(preview);
  const { appId, zoneId } = items[0]!;
  if (
    items.some((item) => item.appId !== appId || item.zoneId !== zoneId) ||
    new Set(items.map((item) => item.recordId)).size !== items.length ||
    new Set(items.map((item) => item.id)).size !== items.length
  )
    throw Error('invalid_proposal_selection');
  return proposalReviewInput.parse({
    appId,
    zoneId,
    items: decisions.map(({ id, action }) => {
      const item = items.find((proposal) => proposal.id === id);
      if (
        !item ||
        !(action === 'undo'
          ? item.canUndo
          : action === 'approve'
            ? item.canApprove
            : item.state === 'pending')
      ) {
        throw Error('proposal_conflict');
      }
      return { id, action, expectedOp: action === 'undo' ? item.appliedOp : item.expectedOp };
    }),
  });
}
