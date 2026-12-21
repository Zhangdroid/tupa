import { time, uuid, validate, type CloudRecord } from '@tupa/schemas';
import { automationAccess, type AutomationAccess } from '@tupa/schemas/automation';
import { draftContent } from '@tupa/schemas/reviewed-drafts';
import { reminderState } from '@tupa/schemas/reminders';
import { assetHash } from './assets';
import type { OfflineReplica, ReplicaScope } from './offline';
import { uuid7 } from './uuid';

export type { AutomationAccess, AutomationRule } from '@tupa/schemas/automation';

type Scope = Omit<ReplicaScope, 'grantId'>;
type Access = (ruleId: string, recordId: string) => AutomationAccess | undefined;
type Decision = { action: 'create'; confirm: true; fingerprint: string };

function task(title: string) {
  const draft = draftContent.parse({ type: 'tupa.task', payload: { title } });
  if (draft.type !== 'tupa.task') throw Error('invalid_automation_output');
  return { type: draft.type, payload: { title: draft.payload.title } };
}
function reminder(title: string, start: string, minutes: number) {
  const value = Date.parse(start) + minutes * 60000;
  if (!Number.isSafeInteger(value) || Math.abs(value) > 8640000000000000)
    throw Error('invalid_due');
  const due = new Date(value).toISOString();
  if (!time.safeParse(due).success) throw Error('invalid_due');
  const reminderV1 = reminderState.parse({
    state: 'scheduled',
    seriesId: uuid7(),
    occurrence: 0,
    originalDue: due,
  });
  return { type: 'tupa.reminder' as const, payload: { title, due, reminderV1 } };
}

interface Plan extends Scope {
  ruleId: string;
  recordId: string;
  sourceType: 'tupa.booking' | 'tupa.event';
  start: string;
  source: string;
  draft: ReturnType<typeof task> | ReturnType<typeof reminder>;
}
export interface AutomationPreview extends Plan {
  fingerprint: string;
}

type Result =
  | { state: 'ineligible'; reason: 'missing' | 'inactive' | 'unsupported' | 'unscheduled' }
  | { state: 'existing'; id: string }
  | { state: 'review'; preview: AutomationPreview };

function digest(value: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(value)).buffer);
}

/** Same-zone local previews only. The host owns authorization, UI and triggering. */
export class LocalAutomation {
  private readonly scope: Scope;
  private generation = 0;
  private readonly reviews = new Map<
    string,
    { plan: string; input: CloudRecord; access: string }
  >();

  constructor(
    private readonly replica: OfflineReplica,
    scope: ReplicaScope,
    private readonly current: Access,
  ) {
    replica.assertScope(scope);
    const origin = new URL(scope.origin);
    if (
      scope.grantId !== undefined ||
      origin.username ||
      origin.password ||
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash
    )
      throw Error('invalid_automation_scope');
    this.scope = {
      origin: origin.origin,
      accountId: uuid.parse(scope.accountId),
      zoneId: uuid.parse(scope.zoneId),
    };
  }

  private permission(ruleId: string, recordId: string) {
    const parsed = automationAccess.safeParse(this.current(ruleId, recordId));
    if (
      !parsed.success ||
      parsed.data.expiresAt <= Date.now() ||
      parsed.data.origin !== this.scope.origin ||
      parsed.data.accountId !== this.scope.accountId ||
      parsed.data.zoneId !== this.scope.zoneId ||
      parsed.data.recordId !== recordId ||
      parsed.data.rule.id !== ruleId
    )
      throw Error('automation_access_denied');
    return parsed.data;
  }

  async preview(ruleId: string, recordId: string): Promise<Result> {
    const generation = this.generation;
    const access = this.permission(uuid.parse(ruleId), uuid.parse(recordId));
    const { rule } = access;
    const input = this.replica.get(recordId);
    if (!input) return { state: 'ineligible', reason: 'missing' };
    if (input.zoneId !== this.scope.zoneId || input.type !== rule.sourceType)
      return { state: 'ineligible', reason: 'unsupported' };
    const status =
      typeof input.payload.status === 'string' ? input.payload.status.trim().toLowerCase() : '';
    if (input.deleted || ['cancelled', 'canceled', 'completed'].includes(status))
      return { state: 'ineligible', reason: 'inactive' };
    const start = time.safeParse(input.payload.start);
    if (!start.success || !Number.isFinite(Date.parse(start.data)))
      return { state: 'ineligible', reason: 'unscheduled' };
    const source =
      'automation:v1:' + (await digest([this.scope.zoneId, rule.id, input.id, rule.target]));
    const draft =
      rule.target === 'tupa.task'
        ? task(rule.title)
        : reminder(rule.title, start.data, rule.offsetMinutes);
    validate(draft.type, draft.payload);
    const plan: Plan = {
      ...this.scope,
      ruleId,
      recordId,
      sourceType: rule.sourceType,
      start: start.data,
      source,
      draft,
    };
    const fingerprint = await digest([uuid7(), access, input, plan]);
    const grant = JSON.stringify(access);
    if (
      grant !== JSON.stringify(this.permission(ruleId, recordId)) ||
      generation !== this.generation ||
      JSON.stringify(this.replica.get(recordId)) !== JSON.stringify(input)
    )
      throw Error('review_changed');
    const existing = this.replica.derivedId(draft.type, source);
    if (existing) return { state: 'existing', id: existing };
    const preview = { ...plan, fingerprint };
    this.reviews.set(fingerprint, { plan: JSON.stringify(preview), input, access: grant });
    return { state: 'review', preview };
  }

  /** Recheck an open review after a local edit, sync or change of access. */
  isCurrent(preview: AutomationPreview) {
    const saved = this.reviews.get(preview.fingerprint);
    if (!saved || saved.plan !== JSON.stringify(preview)) return false;
    try {
      const { ruleId, recordId, source, draft } = JSON.parse(saved.plan) as AutomationPreview;
      if (
        saved.access === JSON.stringify(this.permission(ruleId, recordId)) &&
        this.reviews.has(preview.fingerprint) &&
        JSON.stringify(this.replica.get(recordId)) === JSON.stringify(saved.input) &&
        !this.replica.derivedId(draft.type, source)
      )
        return true;
    } catch {
      // An unavailable permission source or database invalidates the review.
    }
    this.cancel(preview);
    return false;
  }

  /** Cancel a local preview. Already approved records and pending edits stay intact. */
  cancel(preview: AutomationPreview) {
    this.reviews.delete(preview.fingerprint);
  }
  /** Forget every outstanding preview when the host switches account or revokes access. */
  clear() {
    this.generation++;
    this.reviews.clear();
  }

  approve(preview: AutomationPreview, decision: Decision) {
    if (
      decision?.action !== 'create' ||
      decision.confirm !== true ||
      decision.fingerprint !== preview.fingerprint
    )
      throw Error('automation_confirmation_required');
    const saved = this.reviews.get(decision.fingerprint);
    if (!saved || saved.plan !== JSON.stringify(preview)) throw Error('review_changed');
    // Read exclusively from the copy retained when the user saw the draft.
    const { ruleId, recordId, draft, source } = JSON.parse(saved.plan) as AutomationPreview;
    try {
      return this.replica.createDerivedOnce(saved.input, { ...draft, source }, () => {
        if (
          saved.access !== JSON.stringify(this.permission(ruleId, recordId)) ||
          !this.reviews.has(decision.fingerprint)
        )
          throw Error('review_changed');
      });
    } catch (error) {
      this.reviews.delete(decision.fingerprint);
      throw error;
    }
  }
}
