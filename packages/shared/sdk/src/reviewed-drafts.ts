import { recordEnvelope } from '@tupa/schemas';
import {
  draftPlan,
  draftPreview,
  draftLinkPlan,
  draftLinkPreview,
  type DraftPreview,
  type DraftSource,
  type DraftLinkPreview,
} from '@tupa/schemas/reviewed-drafts';
import { assetHash } from './assets';
import { uuid7 } from './uuid';

export type { DraftPreview, DraftSource, DraftLinkPreview };
export type DraftConfirmation<Action extends 'create' | 'link' | 'undo'> = {
  confirm: true;
  action: Action;
  fingerprint: string;
};

type Scope = Pick<DraftPreview, 'origin' | 'accountId' | 'zoneId'>;
function fingerprint(value: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(value)).buffer);
}

export async function planDraft(scope: Scope, input: unknown) {
  const plan = draftPlan.safeParse({
    version: 1,
    ...scope,
    id: uuid7(),
    op: uuid7(),
    undoOp: uuid7(),
    draft: input,
  });
  if (!plan.success) throw Error('invalid_draft');
  return { ...plan.data, fingerprint: await fingerprint(plan.data) };
}

async function checkedDraft(input: DraftPreview) {
  const parsed = draftPreview.safeParse(input);
  if (!parsed.success) throw Error('invalid_draft');
  const { fingerprint: expected, ...plan } = parsed.data;
  if ((await fingerprint(plan)) !== expected) throw Error('draft_changed');
  return parsed.data;
}

export async function previewDraftSource(
  target: DraftPreview,
  source: DraftSource,
): Promise<DraftLinkPreview> {
  const parsed = draftLinkPlan.safeParse({ target, source });
  if (!parsed.success) throw Error('invalid_draft_source');
  const plan = parsed.data;
  if (plan.target.draft.type !== 'tupa.event' || plan.target.zoneId === plan.source.ref.zoneId)
    throw Error('invalid_draft_source');
  await checkedDraft(plan.target);
  return { ...plan, fingerprint: await fingerprint(plan) };
}

export async function approvedDraft(
  input: DraftPreview,
  action: 'create' | 'undo',
  confirmation: DraftConfirmation<'create' | 'undo'>,
) {
  const preview = await checkedDraft(input);
  if (
    confirmation?.confirm !== true ||
    confirmation.action !== action ||
    confirmation.fingerprint !== preview.fingerprint
  )
    throw Error('draft_confirmation_required');
  return preview;
}

export async function approvedLink(
  input: DraftLinkPreview,
  confirmation: DraftConfirmation<'link'>,
) {
  const parsed = draftLinkPreview.safeParse(input);
  if (!parsed.success) throw Error('invalid_draft_source');
  const preview = await previewDraftSource(parsed.data.target, parsed.data.source);
  if (
    confirmation?.confirm !== true ||
    confirmation.action !== 'link' ||
    confirmation.fingerprint !== preview.fingerprint ||
    parsed.data.fingerprint !== preview.fingerprint
  )
    throw Error('draft_confirmation_required');
  return preview;
}

// The generic create API can replay an earlier operation. Refuse a different
// payload, an intervening edit, or an unrelated record with the same identity.
export function checkedReceipt(plan: DraftPreview, value: unknown, deleted: boolean) {
  const result = recordEnvelope.safeParse(value);
  if (!result.success) throw Error('invalid_draft_receipt');
  const row = result.data;
  const fields = Object.entries(plan.draft.payload);
  if (
    row.zoneId !== plan.zoneId ||
    row.id !== plan.id ||
    row.type !== plan.draft.type ||
    row.deleted !== deleted ||
    row.updatedBy !== plan.accountId ||
    row.source !== undefined ||
    fields.length !== Object.keys(row.payload).length ||
    fields.some(([key, value]) => JSON.stringify(row.payload[key]) !== JSON.stringify(value))
  )
    throw Error('draft_conflict');
  return row;
}
