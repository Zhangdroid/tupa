import { projectionAuditPurpose } from '@tupa/schemas/projections';
import { accessAuditPage, type AccessAuditEvent } from '@tupa/schemas/access-audit';
import { uuid } from '@tupa/schemas';
import { authorizations, type NamedGrant } from '@tupa/schemas/authorizations';
import { storedGrant, type AppGrant } from '@tupa/schemas/evidence';
import type { Binding } from '@tupa/schemas/projections';
import type { TupaClient } from './index';

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('access_review_unavailable');
}

// /me endpoints enforce a login session. Fail closed across account changes,
// including changes while a response body is being decoded. Never forward a
// transport error, server message, or validation diagnostic to a caller here.
async function inventory(owner: TupaClient) {
  const session = owner.credentials;
  const { accessToken, refreshToken } = session;
  function checkSession() {
    check(
      owner.credentials === session &&
        session.accessToken === accessToken &&
        session.refreshToken === refreshToken,
    );
  }
  const [logins, access] = await Promise.all([owner.loginSessions(), owner.authorizations()]);
  checkSession();
  const { apps, personalTokens } = authorizations.parse(access);
  check(logins.items.filter((row) => row.current).length === 1);
  check(new Set(logins.items.map((row) => row.id)).size === logins.items.length);
  check(new Set(personalTokens.map((row) => row.id)).size === personalTokens.length);
  check(new Set(apps.map((row) => row.appId)).size === apps.length);
  const grants = apps.flatMap((app) => app.grants);
  check(new Set(grants.map((row) => row.kind + '/' + row.id)).size === grants.length);
  return { sessions: logins.items, apps, personalTokens, grants, checkSession };
}

// No dynamic keys, free-form strings, identifiers, timestamps or details.
// This path never fetches selected references or participant bindings.
export async function summarizeAccess(owner: TupaClient) {
  try {
    const { sessions, apps, personalTokens, grants, checkSession } = await inventory(owner);
    checkSession();
    const evidence = grants.filter((grant) => grant.kind === 'evidence');
    return {
      version: 1 as const,
      sessions: sessions.length,
      otherSessions: sessions.filter((row) => !row.current).length,
      personalTokens: personalTokens.length,
      allZoneTokens: personalTokens.filter((row) => row.zoneId === null).length,
      writeTokens: personalTokens.filter((row) => row.scope === 'write').length,
      apps: apps.length,
      fixedEvidence: evidence.filter((row) => 'selectionCount' in row.access).length,
      ongoingEvidence: evidence.filter((row) => 'policy' in row.access).length,
      mcpEvidence: evidence.filter((row) => row.allowMcp).length,
      projections: grants.filter((row) => row.kind === 'projection').length,
      proposalOnly: grants.filter((row) => row.kind === 'proposal').length,
      appCredentials: grants.filter((row) => row.kind === 'app').length,
    };
  } catch {
    throw Error('access_review_unavailable');
  }
}

function describeGrant(
  appId: string,
  grant: NamedGrant,
  selected: Map<string, AppGrant>,
  bindings: Map<string, Binding>,
) {
  if (grant.kind === 'proposal') return { ...grant, review: [] as const };
  if (grant.kind === 'app')
    return {
      ...grant,
      review: [
        ...(grant.access.length ? ['cross_app_access' as const] : []),
        ...(grant.allowMemory ? ['app_memory' as const] : []),
        ...(grant.allowMcp ? ['app_mcp' as const] : []),
      ],
    };
  if (grant.kind === 'projection') {
    const binding = bindings.get(grant.bindingId);
    check(binding?.pending === false);
    return {
      ...grant,
      zoneId: uuid.parse(binding.zoneId),
      review: ['ongoing_projection'] as const,
    };
  }
  const mcp = grant.allowMcp ? ['evidence_mcp' as const] : [];
  if ('policy' in grant.access) {
    return { ...grant, access: grant.access, review: ['ongoing_evidence' as const, ...mcp] };
  }

  const detail = selected.get(grant.id);
  check(detail && detail.expiresAt === grant.expiresAt);
  const { id, createdAt, expiresAt, ...raw } = detail;
  const checked = storedGrant.parse(raw);
  check(
    id === grant.id &&
      Number.isSafeInteger(createdAt) &&
      createdAt < expiresAt &&
      checked.appId === appId &&
      checked.zoneId === grant.zoneId &&
      checked.allowMcp === grant.allowMcp &&
      'sources' in checked &&
      checked.sources.length === grant.access.selectionCount,
  );
  const sources = checked.sources.map(({ zoneId, recordId, revision, kind, method, anchor }) => {
    check(zoneId === grant.zoneId);
    return { recordId, revision, kind, method, anchor };
  });
  return { ...grant, access: { ...grant.access, sources }, review: mcp };
}

/** Private owner data. Use summarizeAccess separately for a count-only view. */
export async function reviewAccess(owner: TupaClient) {
  try {
    const { sessions, apps, personalTokens, grants, checkSession } = await inventory(owner);
    const fixed = grants.filter((g) => g.kind === 'evidence' && 'selectionCount' in g.access);
    checkSession();
    const [evidence, participants] = await Promise.all([
      fixed.length ? owner.appGrants() : { items: [] },
      grants.some((g) => g.kind === 'projection') ? owner.bindings() : { items: [] },
    ]);
    checkSession();
    const selected = new Map(evidence.items.map((row) => [row.id, row]));
    const bindings = new Map(participants.items.map((row) => [row.id, row]));
    check(selected.size === evidence.items.length && bindings.size === participants.items.length);
    if (fixed.length)
      check(evidence.items.filter((row) => 'sources' in row).length === fixed.length);
    return {
      version: 1 as const,
      sessions: sessions.map(({ id, createdAt, current, accessExpiresAt, expiresAt }) => ({
        id,
        createdAt,
        current,
        accessExpiresAt,
        expiresAt,
        scope: 'account' as const,
        review: current ? [] : ['other_login' as const],
      })),
      personalTokens: personalTokens.map((token) => ({
        ...token,
        review: [
          ...(token.zoneId === null ? ['all_zones' as const] : []),
          ...(token.scope === 'write' ? ['record_write' as const] : []),
        ],
      })),
      apps: apps.map(({ appId, grants }) => ({
        appId,
        grants: grants.map((grant) => describeGrant(appId, grant, selected, bindings)),
      })),
    };
  } catch {
    throw Error('access_review_unavailable');
  }
}

export type AccessReview = Awaited<ReturnType<typeof reviewAccess>>;
export type AccessSummary = Awaited<ReturnType<typeof summarizeAccess>>;

type FlowEvent = Pick<AccessAuditEvent, 'seq' | 'source' | 'result' | 'recipient'>;
type Recipient = Exclude<AccessAuditEvent['recipient'], 'session'> | 'proposal';
interface Destination {
  grantId: string;
  appId: string | null;
  recipient: Recipient;
  events: FlowEvent[];
}

function counts() {
  return { ok: 0, denied: 0, error: 0 };
}

function prepareFlows(access: Awaited<ReturnType<typeof inventory>>) {
  const destinations = new Map<string, Destination>();
  const named = new Map<string, NamedGrant>();
  for (const { appId, grants } of access.apps)
    for (const grant of grants) {
      const key = grant.kind + '/' + grant.id;
      destinations.set(key, { appId, grantId: grant.id, recipient: grant.kind, events: [] });
      named.set(key, grant);
    }
  for (const token of access.personalTokens) {
    destinations.set(token.scope + '/' + token.id, {
      appId: null,
      grantId: token.id,
      recipient: token.scope,
      events: [],
    });
  }
  const sessions: FlowEvent[] = [],
    notInInventory: FlowEvent[] = [];
  const routes = {
    evidenceHttp: counts(),
    evidenceMcp: counts(),
    projectionHttp: counts(),
    appHttp: counts(),
    appMcp: counts(),
    readMcp: counts(),
    writeMcp: counts(),
    sessionMcp: counts(),
  };
  function add(event: AccessAuditEvent) {
    const { recipient, source, result, seq, grantId, appId, purpose } = event;
    const proof = { seq, source, result, recipient };
    if (recipient === 'session') {
      check(grantId === null && appId === null && source === 'mcp');
      sessions.push(proof);
      routes.sessionMcp[result]++;
      return;
    }
    check(grantId !== null);
    if (recipient === 'evidence') {
      check(appId !== null);
      (source === 'mcp' ? routes.evidenceMcp : routes.evidenceHttp)[result]++;
    } else if (recipient === 'projection') {
      check(source === 'http' && appId !== null);
      routes.projectionHttp[result]++;
    } else if (recipient === 'app') {
      check(appId !== null);
      (source === 'mcp' ? routes.appMcp : routes.appHttp)[result]++;
    } else {
      check(source === 'mcp' && appId === null);
      (recipient === 'read' ? routes.readMcp : routes.writeMcp)[result]++;
    }
    // Never join by app label or attribute historical sessions to a current device.
    const key = recipient + '/' + grantId;
    const linked = destinations.get(key);
    if (!linked) {
      notInInventory.push(proof);
      return;
    }
    check(linked.appId === appId);
    const grant = named.get(key);
    if (grant?.kind === 'app') check(source !== 'mcp' || grant.allowMcp || result !== 'ok');
    if (grant?.kind === 'projection') check(projectionAuditPurpose(grant.purpose) === purpose);
    if (grant?.kind === 'evidence') {
      check(purpose === ('policy' in grant.access ? grant.access.policy.kind : 'fixed'));
      check(source !== 'mcp' || grant.allowMcp || result !== 'ok');
    }
    linked.events.push(proof);
  }

  function finish(hasMore: boolean) {
    const active = { successObserved: 0, failedOnly: 0, notObserved: 0, outsideAudit: 0 };
    const credentials = Array.from(destinations.values(), (row) => {
      const state =
        // The audit covers an app's cross-app reads, not sync of its own records over HTTP.
        row.recipient === 'proposal' || (row.recipient === 'app' && !row.events.length)
          ? ('outsideAudit' as const)
          : row.events.some((event) => event.result === 'ok')
            ? ('successObserved' as const)
            : row.events.length
              ? ('failedOnly' as const)
              : ('notObserved' as const);
      active[state]++;
      return { ...row, state };
    });
    const total = Object.values(routes).reduce(
      (sum, row) => sum + row.ok + row.denied + row.error,
      0,
    );
    // All output keys below are fixed. Never include a reference or dynamic app label.
    const summary = {
      version: 1 as const,
      hasMore,
      events: total,
      loginSessions: access.sessions.length,
      apps: access.apps.length,
      credentials: credentials.length,
      active,
      routes,
      notInInventoryEvents: notInInventory.length,
    };
    return { summary, credentials, sessions, notInInventory };
  }
  return { add, finish };
}

/** Bounded owner-only joins. Event sequence references remain private. */
export async function reviewDataFlows(
  owner: TupaClient,
  { maxEvents = 500 }: { maxEvents?: number } = {},
) {
  try {
    check(Number.isSafeInteger(maxEvents) && maxEvents >= 1 && maxEvents <= 5000);
    const access = await inventory(owner);
    access.checkSession();
    const flow = prepareFlows(access);
    let remaining = maxEvents;
    let before: number | undefined;
    do {
      const limit = Math.min(remaining, 100);
      const page = accessAuditPage.parse(
        await owner.accessAudit({ limit, ...(before === undefined ? {} : { before }) }),
      );
      access.checkSession();
      check(page.items.length <= limit);
      if (before !== undefined) check(page.items.length > 0);
      // No filters are submitted. Account-local sequences are contiguous.
      for (const event of page.items) {
        if (before !== undefined) check(event.seq === before - 1);
        flow.add(event);
        before = event.seq;
        remaining--;
      }
      if (page.next === undefined) {
        check(before === undefined || before === 1);
        before = undefined;
        break;
      }
      check(page.items.length > 0 && page.next === before && page.next > 1);
    } while (remaining > 0);
    const fresh = authorizations.parse(await owner.authorizations());
    access.checkSession();
    check(
      JSON.stringify(fresh.apps) === JSON.stringify(access.apps) &&
        JSON.stringify(fresh.personalTokens) === JSON.stringify(access.personalTokens),
    );
    return flow.finish(before !== undefined);
  } catch {
    throw Error('access_review_unavailable');
  }
}

/** Aggregate counts and coverage only. No delivery, storage, model call or mutation. */
export async function summarizeDataFlows(owner: TupaClient, options?: { maxEvents?: number }) {
  return (await reviewDataFlows(owner, options)).summary;
}

export type DataFlowReview = Awaited<ReturnType<typeof reviewDataFlows>>;
export type DataFlowSummary = DataFlowReview['summary'];
