import { time, uuid, validate, type CloudRecord } from '@tupa/schemas';
import {
  automationAccess,
  automationRule,
  type AutomationRule,
  type AutomationAccess,
} from '@tupa/schemas/automation';
import { draftContent } from '@tupa/schemas/reviewed-drafts';
import { reminderState } from '@tupa/schemas/reminders';
import { assetHash } from './assets';
import { canonicalScope, scopeKey } from './access-lock';
import type { OfflineReplica, OfflineSQLite, ReplicaScope } from './offline';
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

export interface SavedRule {
  rule: AutomationRule;
  revision: string;
  paused: boolean;
}

type SimulationStep = { recordId: string } & (
  | { state: 'unavailable' | 'existing' }
  | Extract<Result, { state: 'ineligible' }>
  | { state: 'would_create'; type: 'tupa.task' | 'tupa.reminder'; title: string; due?: string }
);

function decodeRule(row: Record<string, unknown>): SavedRule {
  const rule = automationRule.parse(JSON.parse(String(row.definition)));
  if (rule.id !== row.id || (row.paused !== 0 && row.paused !== 1))
    throw Error('invalid_stored_rule');
  return { rule, revision: uuid.parse(row.revision), paused: row.paused === 1 };
}

/** Local rule definitions only. Every preview still needs an independent live grant. */
export class LocalRuleBook {
  private readonly key: string;
  private readonly scope: Scope;
  private closed = false;

  constructor(
    private readonly db: OfflineSQLite,
    private readonly replica: OfflineReplica,
    input: ReplicaScope,
    private readonly current: Access,
  ) {
    const scope = canonicalScope(input);
    if (scope.grantId !== undefined) throw Error('invalid_automation_scope');
    uuid.parse(scope.accountId);
    replica.assertScope(scope, db);
    this.scope = scope;
    this.key = scopeKey(scope);
    this.check();
    db.exec(`CREATE TABLE IF NOT EXISTS tupa_automation_rules_v1 (
      scope TEXT NOT NULL,id TEXT NOT NULL,revision TEXT NOT NULL,
      definition TEXT NOT NULL,paused INTEGER NOT NULL CHECK(paused IN (0,1)),
      PRIMARY KEY(scope,id)
    )`);
  }

  private check() {
    if (this.closed) throw Error('rule_book_closed');
    this.replica.status();
  }

  close() {
    this.closed = true;
  }

  list(limit = 30, after?: string) {
    this.check();
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error('invalid_limit');
    return this.db
      .all(
        'SELECT * FROM tupa_automation_rules_v1 WHERE scope=? AND id>? ORDER BY id LIMIT ?',
        this.key,
        after === undefined ? '' : uuid.parse(after),
        limit,
      )
      .map(decodeRule);
  }

  get(id: string) {
    this.check();
    const row = this.db.all(
      'SELECT * FROM tupa_automation_rules_v1 WHERE scope=? AND id=?',
      this.key,
      uuid.parse(id),
    )[0];
    return row ? decodeRule(row) : undefined;
  }

  /** null means create only. A change or pause always invalidates earlier reviews. */
  save(
    input: AutomationRule,
    options: { expectedRevision: string | null; paused: boolean },
  ): SavedRule {
    const rule = automationRule.parse(input);
    const { expectedRevision, paused } = options;
    if (typeof paused !== 'boolean') throw Error('invalid_rule_state');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const saved = this.get(rule.id);
      if ((saved?.revision ?? null) !== expectedRevision) throw Error('rule_changed');
      const revision = uuid7();
      this.db.run(
        `INSERT INTO tupa_automation_rules_v1(scope,id,revision,definition,paused)
        VALUES(?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET
        revision=excluded.revision,definition=excluded.definition,paused=excluded.paused`,
        this.key,
        rule.id,
        revision,
        JSON.stringify(rule),
        Number(paused),
      );
      this.db.exec('COMMIT');
      return { rule, revision, paused };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  setPaused(id: string, expectedRevision: string, paused: boolean) {
    const saved = this.get(id);
    if (!saved) throw Error('rule_changed');
    return this.save(saved.rule, { expectedRevision, paused });
  }

  private active(id: string, revision: string) {
    const saved = this.get(id);
    if (!saved || saved.revision !== revision) throw Error('rule_changed');
    if (saved.paused) throw Error('rule_paused');
    return saved;
  }

  private live(id: string, revision: string): Access {
    const saved = this.active(id, revision);
    return (ruleId, recordId) => {
      if (ruleId !== id) return;
      this.active(id, revision);
      const grant = automationAccess.safeParse(this.current(ruleId, recordId));
      this.active(id, revision);
      if (grant.success && JSON.stringify(grant.data.rule) === JSON.stringify(saved.rule))
        return grant.data;
      return;
    };
  }

  /** A review handle is pinned to one saved revision, including inside approval. */
  open(id: string, revision: string) {
    return new LocalAutomation(this.replica, this.scope, this.live(id, revision));
  }

  /** Never hand out the ephemeral reviews or any approval capability. */
  async simulate(id: string, revision: string, recordIds: readonly string[]) {
    if (!recordIds.length || recordIds.length > 64 || new Set(recordIds).size !== recordIds.length)
      throw Error('invalid_simulation_selection');
    const selection = recordIds.map((key) => uuid.parse(key));
    const live = this.live(id, revision);
    const authorizations = new Map<string, string>();
    const rules = new LocalAutomation(this.replica, this.scope, (ruleId, key) => {
      const grant = live(ruleId, key);
      if (grant && !authorizations.has(key)) authorizations.set(key, JSON.stringify(grant));
      return grant;
    });
    const steps: SimulationStep[] = [];
    const previews: AutomationPreview[] = [];
    try {
      for (const recordId of selection) {
        let result: Result;
        try {
          result = await rules.preview(id, recordId);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'automation_access_denied')
            throw error;
          steps.push({ recordId, state: 'unavailable' });
          continue;
        }
        if (result.state === 'review') {
          const { draft } = result.preview;
          previews.push(result.preview);
          steps.push({
            recordId,
            state: 'would_create',
            type: draft.type,
            title: draft.payload.title,
            ...(draft.type === 'tupa.reminder' ? { due: draft.payload.due } : {}),
          });
        } else if (result.state === 'existing') steps.push({ recordId, state: 'existing' });
        else steps.push({ recordId, ...result });
      }
      this.active(id, revision);
      if (previews.some((preview) => !rules.isCurrent(preview))) throw Error('review_changed');
      for (const step of steps) {
        if (step.state === 'unavailable' || step.state === 'would_create') continue;
        const grant = live(id, step.recordId);
        if (
          !grant ||
          grant.expiresAt <= Date.now() ||
          authorizations.get(step.recordId) !== JSON.stringify(grant)
        )
          throw Error('review_changed');
      }
      return { ruleId: id, revision, steps };
    } finally {
      rules.clear();
    }
  }
}

export { ProjectionAutomation, type ProjectionTaskPreview } from './projection-automation';
export type { ProjectionAutomationAccess } from '@tupa/schemas/automation';
