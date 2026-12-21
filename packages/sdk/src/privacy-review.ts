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
