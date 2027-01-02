import { userSettings, userSettingsChange } from '@tupa/schemas/profile';
import { changeSetPage, changeSetQuery, changeSetResult } from '@tupa/schemas/change-sets';
import {
  assistantAgreement,
  assistantConversation,
  assistantConversations,
  assistantModels,
  assistantQuestion,
  assistantSettings,
  assistantSettingsInput,
  assistantState,
} from '@tupa/schemas/assistant';
import {
  connectionApproval,
  connectionChange,
  connectionApproved,
  connectionPreview,
  connectionPreviewInput,
} from '@tupa/schemas/connections';
import {
  appCredentialInput,
  appMigrationInput,
  appMigrationPage,
  appDeclaration,
  appIdentity,
  appMemoryPage,
  appMemoryQuery,
  installedApp,
  installedApps,
  issuedAppCredential,
  sharedPage,
  sharedQuery,
} from '@tupa/schemas/apps';
import { personGraphInput, personGraph, isolatePerson } from '@tupa/schemas/person-graph';
import {
  memoryRuleInput,
  memorySelection,
  memoryRules,
  memoryRuleReceipt,
  personalMemoryPage,
} from '@tupa/schemas/personal-memory';
import { knowledgeGraph, knowledgeQuery } from '@tupa/schemas/knowledge-graph';
import { entityClusterQuery, entityCluster } from '@tupa/schemas/entity-cluster';
import {
  indexRecordRetry,
  indexRecordPage,
  indexRetryReceipt,
  indexRecordQuery,
} from '@tupa/schemas/index-diagnostics';
import { sandboxResetInput, setupState, setupTicket } from '@tupa/schemas/setup';
import {
  deviceClaim,
  deviceClaimInput,
  devicePreview,
  devicePreviewInput,
  devicePairing,
  deviceSession,
  deviceSessionInput,
  deviceSignIn,
  deviceSignInInput,
} from '@tupa/schemas/device-sign-in';
import { serverPeople } from '@tupa/schemas/people';
import { copyView, copyChange, copyPreview, copyResult } from '@tupa/schemas/copies';
import { backupCommand, backupReport } from '@tupa/schemas/backups';
import { recoveryStatus, serverCheck, serverStatus } from '@tupa/schemas/server-status';
import { problemReports, problems } from '@tupa/schemas/problems';
import { loginSessions, authorizationImpact } from '@tupa/schemas/sessions';
import {
  proposalPreviewInput,
  proposalReviewInput,
  proposalPreview,
  proposalReview,
} from '@tupa/schemas/proposal-batch';
import {
  binQuery,
  eraseInput,
  eraseResult,
  inventory,
  inventoryPage,
  inventoryQuery,
} from '@tupa/schemas/inventory';
import {
  historyQuery,
  historyPage,
  multiZoneHistoryQuery,
  multiZoneHistoryPage,
} from '@tupa/schemas/timeline';
import { duplicatePreview, duplicatePreviewInput } from '@tupa/schemas/duplicate-preview';
import {
  reindexQuery,
  reindexJob,
  reindexPage,
  resumeReindex,
  submitReindex,
} from '@tupa/schemas/reindex';
import { appManifestCatalog } from '@tupa/schemas/app-manifests';
import { authorizations, revokeApplicationInput } from '@tupa/schemas/authorizations';
import { streamLimit } from '../assets/limits';
import { syncWatchResult } from '@tupa/schemas/sync-watch';
import {
  proposalGrantInput,
  proposalGrant,
  proposalInput,
  proposalReceipt,
  proposalDetail,
  proposalPage,
  proposalQuery,
  proposalSummary,
  proposalDecision,
  proposalRejection,
} from '@tupa/schemas/proposals';
import {
  worldCapabilities,
  worldFlightQuery,
  worldFlights,
  worldLandmarkQuery,
  worldLandmarks,
  worldPageQuery,
  worldPhotoQuery,
  worldPhotos,
  worldPhotoUse,
  worldPlaceQuery,
  worldPlaces,
  worldWeather,
  worldWeatherDays,
  worldWeatherDaysQuery,
  worldRateQuery,
  worldRates,
  worldWeatherQuery,
} from '@tupa/schemas/world';
import { projectionDeltaInput, projectionDeltaPage } from '@tupa/schemas/projection-delta';
import { accessAuditPage, accessAuditQuery } from '@tupa/schemas/access-audit';
import {
  entityGraphPage,
  entityIdentityQuery,
  entityRelationsQuery,
  entityTimelineQuery,
} from '@tupa/schemas/entity-graph';
import { referenceInput, referencePage, referenceQuery } from '@tupa/schemas/references';
import { duplicateConfirmation, duplicateCandidate } from '@tupa/schemas/entities';
import {
  createdZoneInvite,
  joined,
  joinedZones,
  joinInput,
  joinPreview,
  memberRoleInput,
  zoneInviteInput,
  zoneInvites,
  zoneMembers,
} from '@tupa/schemas/members';
import { zoneInput } from '../sharing/zones';
import { projectionBodies } from '../projections/access';
import { appGrantInput, appGrantPreviewInput, revokeAppGrantsInput } from '@tupa/schemas/evidence';
import { contextQuery } from '../memory/context';
import { memoryQuery } from '../memory/search';
import { processInput } from '../memory/routes';
import { invocation, planInput, inferencePlan, backgroundStatus } from '@tupa/schemas/inference';
import { shareBodies } from '../sharing/routes';
import { z } from 'zod';
import { kind, mutation, payload, uuid } from '@tupa/schemas';
import { recordEnvelope as restored } from '@tupa/schemas';
import {
  confirmation,
  displayName,
  emailAddress,
  newPassword,
  passwordInput,
  tokenInput,
} from '../auth/validation';
import { applicant } from '../auth/registration';
import type { CloudApp } from './types';
import { parameters as meanings, reference } from './reference';

const signIn = z.object({
  email: emailAddress,
  password: passwordInput,
  device: z.string().optional(),
});
/** An account without a password needs a recent login instead. */
const seq = z.int().nonnegative();
const bodies: Record<string, z.ZodType> = {
  'POST /v1/copies': copyChange,
  'POST /v1/copy-run': copyResult,
  'POST /v1/me/server/backups': backupCommand,
  'PUT /v1/me/apps/{appId}': appDeclaration,
  'POST /v1/me/apps/{appId}/migrate': appMigrationInput,
  'POST /v1/me/apps/{appId}/credentials': appCredentialInput,
  'POST /v1/me/connections/preview': connectionPreviewInput,
  'POST /v1/me/connections': connectionApproval,
  'PUT /v1/me/connections/{appId}': connectionChange,
  'POST /v1/world/photos/used': worldPhotoUse,
  'POST /v1/world/page': worldPageQuery,
  'POST /v1/me/people/graph': personGraphInput,
  'POST /v1/me/people/isolation': isolatePerson,
  'POST /v1/me/memory-rules': memoryRuleInput,
  'POST /v1/me/personal-memories/query': memorySelection,
  'POST /v1/me/authorizations/impact': revokeApplicationInput,
  'POST /v1/me/authorizations/revoke': revokeApplicationInput,
  ...shareBodies,
  'POST /v1/projections/delta': projectionDeltaInput,
  'POST /v1/me/proposals/preview': proposalPreviewInput,
  'POST /v1/me/proposals/review': proposalReviewInput,
  'POST /v1/ai/proposals': proposalInput,
  'POST /v1/me/proposal-grants': proposalGrantInput,
  'POST /v1/me/proposals/{id}/approve': proposalDecision,
  'POST /v1/me/proposals/{id}/reject': proposalRejection,
  'POST /v1/me/proposals/{id}/undo': proposalDecision,
  ...projectionBodies,
  'POST /v1/auth/passkeys/register/options': confirmation,
  'POST /v1/auth/passkeys/signup/options': applicant,
  'POST /v1/auth/passkeys/signup/verify': applicant.extend({
    transaction: tokenInput,
    response: z.looseObject({ id: z.string() }),
    label: displayName.optional(),
  }),
  'POST /v1/auth/recovery-codes': confirmation,
  'POST /v1/auth/recover': z.object({
    email: emailAddress,
    code: z.string(),
    device: z.string().optional(),
  }),
  'POST /v1/auth/passkeys/register/verify': z.object({
    transaction: tokenInput,
    response: z.looseObject({ id: z.string() }),
    label: displayName.optional(),
  }),
  'POST /v1/auth/passkeys/login/verify': z.object({
    transaction: tokenInput,
    response: z.looseObject({ id: z.string() }),
  }),
  'POST /v1/auth/passkeys/remove': confirmation.extend({ id: z.string() }),
  'POST /v1/auth/passkeys/policy': confirmation.extend({ requireBoth: z.boolean() }),
  'POST /v1/auth/passkeys/recover': z.object({ transaction: tokenInput, code: z.string() }),
  'POST /v1/auth/setup': z.object({ bootstrap: z.string() }),
  'POST /v1/auth/login': signIn,
  'POST /v1/auth/register': signIn.extend({
    password: newPassword,
    name: displayName.optional(),
    bootstrap: z.string().optional(),
    invite: tokenInput.optional(),
    join: tokenInput.optional(),
  }),
  'POST /v1/auth/device': deviceSignInInput,
  'POST /v1/auth/device/session': deviceSessionInput,
  'POST /v1/auth/device/preview': devicePreviewInput,
  'POST /v1/auth/device/claim': deviceClaimInput,
  'POST /v1/auth/sandbox/reset': sandboxResetInput,
  'POST /v1/auth/refresh': z.object({ refreshToken: tokenInput }),
  'POST /v1/auth/reset/request': z.object({ email: emailAddress }),
  'POST /v1/auth/reset': z.object({ token: tokenInput, password: newPassword }),
  'POST /v1/auth/verify': z.object({ token: tokenInput }),
  'POST /v1/auth/invites': z.object({ email: emailAddress }),
  'PATCH /v1/me': z.object({ name: displayName }),
  'PATCH /v1/me/settings': userSettingsChange,
  'POST /v1/me/problems': problemReports,
  'DELETE /v1/me': confirmation,
  'DELETE /v1/me/people/{id}': confirmation,
  'POST /v1/me/password': z.object({
    currentPassword: passwordInput.optional(),
    password: newPassword,
  }),
  'POST /v1/me/app-grants/preview': appGrantPreviewInput,
  'POST /v1/entities/{id}/duplicates': duplicateConfirmation,
  'POST /v1/me/entity-references': referenceInput,
  'POST /v1/me/app-grants': appGrantInput,
  'POST /v1/me/tokens': z.strictObject({
    label: z.string().optional(),
    scope: z.enum(['read', 'write']).default('read'),
    zoneId: uuid.optional(),
    expiresInDays: z.int().min(1).max(90).default(30),
  }),
  'POST /v1/join/preview': joinInput,
  'POST /v1/join': joinInput,
  'POST /v1/zones/{id}/invites': zoneInviteInput,
  'PATCH /v1/zones/{id}/members/{user}': memberRoleInput,
  'POST /v1/zones': zoneInput,
  'PUT /v1/zones/{id}': zoneInput,
  'POST /v1/records': z.object({
    type: kind,
    payload,
    id: uuid.optional(),
    op: uuid.optional(),
    source: z.string().optional(),
  }),
  'PATCH /v1/records/{id}': mutation.omit({ id: true }).extend({ op: uuid.optional() }),
  'POST /v1/records/{id}/restore': z.object({ seq }),
  'POST /v1/sync': z.object({
    operations: z.array(mutation).min(1).max(10),
    checkpoint: z.string().optional(),
  }),
  'POST /v1/restore': z.object({ record: restored }),
  'POST /v1/assets/uploads': z.object({
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    size: z.int().min(0).max(streamLimit),
  }),
  'POST /v1/import': z.object({
    format: z.enum(['markdown', 'json', 'ics', 'vcard', 'eml']),
    content: z.string().max(256000),
  }),
  'POST /v1/ai/invoke': invocation,
  'POST /v1/ai/plan': planInput,
  'PUT /v1/assistant/agreement': assistantAgreement,
  'PUT /v1/assistant/settings': assistantSettingsInput,
  'POST /v1/assistant/questions': assistantQuestion,
  'POST /v1/timeline/history': multiZoneHistoryQuery,
  'POST /v1/me/data/records': inventoryQuery,
  'POST /v1/me/data/bin': binQuery,
  'POST /v1/me/data/erase': eraseInput,
  'POST /v1/entities/duplicates/preview': duplicatePreviewInput,
  'POST /v1/memory/reindex/jobs/{id}/resume': resumeReindex,
  'POST /v1/memory/index/records/retry': indexRecordRetry,
  'POST /v1/memory/reindex/jobs': submitReindex,
  'POST /v1/memory/search': memoryQuery,
  'POST /v1/memory/context': contextQuery,
  'POST /v1/memory/process': processInput,
  'POST /v1/ai/preview': z.object({
    question: z.string().min(1).max(256),
    q: z.string().optional(),
  }),
  'POST /mcp': z.object({ jsonrpc: z.literal('2.0'), method: z.string() }).loose(),
};
const publicRoutes = new Set([
  '/health',
  '/v1/shares/claim',
  '/v1/join/preview',
  '/v1/auth/passkeys/login/options',
  '/v1/auth/passkeys/login/verify',
  '/v1/auth/passkeys/recover',
  '/v1/auth/passkeys/signup/options',
  '/v1/auth/passkeys/signup/verify',
  '/v1/auth/recover',
  '/openapi.json',
  '/v1/auth/setup',
  '/v1/auth/register',
  '/v1/auth/login',
  '/v1/auth/refresh',
  '/v1/auth/device/session',
  '/v1/auth/device/preview',
  '/v1/auth/device/claim',
  '/v1/auth/sandbox/reset',
  '/v1/auth/verify',
  '/v1/auth/reset',
  '/v1/auth/reset/request',
  '/download/{token}',
]);
const filters = [
  'type',
  'q',
  'tag',
  'source',
  'folder',
  'from',
  'to',
  'deleted',
  'offset',
  'limit',
  'lat',
  'lng',
  'km',
];
const worldQueries: Record<string, z.ZodObject> = {
  '/v1/world/flights': worldFlightQuery,
  '/v1/world/landmark': worldLandmarkQuery,
  '/v1/world/photos': worldPhotoQuery,
  '/v1/world/places': worldPlaceQuery,
  '/v1/world/rates': worldRateQuery,
  '/v1/world/weather': worldWeatherQuery,
  '/v1/world/weather/days': worldWeatherDaysQuery,
};
const graphQueries: Record<string, z.ZodObject> = {
  '/v1/entities/{id}/identity': entityIdentityQuery,
  '/v1/entities/{id}/relations': entityRelationsQuery,
  '/v1/entities/{id}/timeline': entityTimelineQuery,
};

const responses: Record<string, z.ZodType> = {
  'POST /v1/join/preview': joinPreview,
  'POST /v1/join': joined,
  'POST /v1/zones/{id}/invites': createdZoneInvite,
  'GET /v1/zones/{id}/invites': zoneInvites,
  'GET /v1/zones/{id}/members': zoneMembers,
  'GET /v1/world': worldCapabilities,
  'GET /v1/world/flights': worldFlights,
  'GET /v1/world/landmark': worldLandmarks,
  'GET /v1/world/photos': worldPhotos,
  'GET /v1/world/places': worldPlaces,
  'GET /v1/world/rates': worldRates,
  'GET /v1/world/weather': worldWeather,
  'GET /v1/world/weather/days': worldWeatherDays,
  'GET /v1/change-sets': changeSetPage,
  'GET /v1/change-sets/{id}': changeSetResult,
  'POST /v1/change-sets/{id}/apply': changeSetResult,
  'POST /v1/change-sets/{id}/dismiss': changeSetResult,
  'POST /v1/change-sets/{id}/undo': changeSetResult,
  'GET /v1/me/settings': userSettings,
  'PATCH /v1/me/settings': userSettings,
  'PUT /v1/me/photo': z.object({ photo: z.string() }),
  'GET /v1/me/apps': installedApps,
  'PUT /v1/me/apps/{appId}': installedApp,
  'POST /v1/me/apps/{appId}/migrate': appMigrationPage,
  'POST /v1/me/apps/{appId}/credentials': issuedAppCredential,
  'POST /v1/me/connections/preview': connectionPreview,
  'POST /v1/me/connections': connectionApproved,
  'GET /v1/app': appIdentity,
  'GET /v1/app/shared': sharedPage,
  'GET /v1/app/memories': appMemoryPage,
  'POST /v1/me/people/graph': personGraph,
  'POST /v1/me/memory-rules': memoryRuleReceipt,
  'GET /v1/me/memory-rules': memoryRules,
  'POST /v1/me/personal-memories/query': personalMemoryPage,
  'GET /v1/me/app-manifests': appManifestCatalog,
  'POST /v1/auth/device': deviceSignIn,
  'POST /v1/auth/device/session': deviceSession,
  'POST /v1/auth/device/pair': devicePairing,
  'POST /v1/auth/device/preview': devicePreview,
  'POST /v1/auth/device/claim': deviceClaim,
  'GET /v1/auth/setup': setupState,
  'POST /v1/auth/setup': setupTicket,
  'POST /v1/auth/sandbox/reset': setupTicket,
  'GET /v1/me/people': serverPeople,
  'GET /v1/me/server': serverStatus,
  'GET /v1/copies': copyView,
  'POST /v1/copies': copyPreview,
  'GET /v1/me/server/backups': backupReport,
  'POST /v1/me/server/backups': backupReport,
  'GET /v1/me/server/recovery': recoveryStatus,
  'POST /v1/me/server/check': serverCheck,
  'GET /v1/me/problems': problems,
  'GET /v1/me/sessions': loginSessions,
  'POST /v1/me/authorizations/impact': authorizationImpact,
  'GET /v1/me/authorizations': authorizations,
  'GET /v1/entities/{id}/graph': knowledgeGraph,
  'GET /v1/entities/{id}/cluster': entityCluster,
  'GET /v1/timeline/history': historyPage,
  'POST /v1/timeline/history': multiZoneHistoryPage,
  'GET /v1/me/data': inventory,
  'POST /v1/me/data/records': inventoryPage,
  'POST /v1/me/data/bin': inventoryPage,
  'POST /v1/me/data/erase': eraseResult,
  'POST /v1/entities/duplicates/preview': duplicatePreview,
  'POST /v1/memory/reindex/jobs/{id}/resume': reindexJob,
  'GET /v1/memory/index/records': indexRecordPage,
  'POST /v1/memory/index/records/retry': indexRetryReceipt,
  'GET /v1/memory/reindex/jobs': reindexPage,
  'POST /v1/memory/reindex/jobs': reindexJob,
  'GET /v1/memory/reindex/jobs/{id}': reindexJob,
  'DELETE /v1/memory/reindex/jobs/{id}': reindexJob,
  'GET /v1/records/connector-target': z.strictObject({ record: restored, op: uuid }),
  'GET /v1/assets/capabilities': z.strictObject({
    directMaxBytes: z.int().positive(),
    multipartMaxBytes: z.int().positive(),
    partSize: z.int().positive(),
    range: z.boolean(),
    streaming: z.boolean(),
  }),
  'GET /v1/sync/watch': syncWatchResult,
  'POST /v1/me/proposals/preview': proposalPreview,
  'POST /v1/me/proposals/review': proposalReview,
  'POST /v1/ai/proposals': proposalReceipt,
  'GET /v1/memory/status': z.object({
    pending: z.int().nonnegative(),
    indexed: z.int().nonnegative(),
    failed: z.int().nonnegative(),
    deferred: z.int().positive().optional(),
  }),
  'POST /v1/memory/process': z.object({
    processed: z.int().nonnegative(),
    failed: z.int().nonnegative(),
    deferred: z.int().positive().optional(),
  }),
  'GET /v1/ai/background': backgroundStatus,
  'POST /v1/ai/plan': inferencePlan,
  'GET /v1/assistant': assistantState,
  'PUT /v1/assistant/agreement': assistantState,
  'PUT /v1/assistant/settings': assistantSettings,
  'GET /v1/assistant/models': assistantModels,
  'GET /v1/assistant/conversations': assistantConversations,
  'GET /v1/assistant/conversations/{id}': assistantConversation,
  'GET /v1/me/proposal-grants': z.object({ items: z.array(proposalGrant) }),
  'POST /v1/me/proposal-grants': proposalGrant.extend({ token: z.string() }),
  'GET /v1/me/proposals': proposalPage,
  'GET /v1/me/proposals/{id}': proposalDetail,
  'POST /v1/me/proposals/{id}/approve': proposalSummary,
  'POST /v1/me/proposals/{id}/reject': proposalSummary,
  'POST /v1/me/proposals/{id}/undo': proposalSummary,
};
const queries: Record<string, string[]> = {
  '/v1/copies': ['zone', 'after', 'id', 'type', 'search'],
  '/v1/copy-run': ['zone', 'after', 'revision', 'cursor'],
  '/v1/copy-run/{hash}': ['zone', 'revision', 'cursor'],
  '/v1/records': filters,
  '/v1/search': filters,
  '/v1/timeline': filters,
  '/v1/records/{id}/history': ['offset'],
  '/v1/sync': ['cursor', 'limit', 'checkpoint'],
  '/v1/projections': ['limit', 'after', 'snapshot'],
  '/v1/assets': ['after'],
  '/v1/me/records': ['type', 'limit', 'after', 'shared'],
  '/v1/me/audit': ['before'],
};
/** The words of `reference.ts`, by request. */
const words = new Map(
  reference.flatMap(({ name, requests }) =>
    Object.entries(requests).map(([op, text]) => {
      const [summary, description] = typeof text === 'string' ? [text] : text;
      return [op, { tags: [name], summary, ...(description && { description }) }] as const;
    }),
  ),
);
function schema(value: z.ZodType) {
  // Recursive JSON fragments use a local definition. Keep references rooted at the component.
  return z.toJSONSchema(value, { io: 'input', unrepresentable: 'any', cycles: 'ref' });
}
export function openapi(app: CloudApp) {
  const paths: Record<string, Record<string, unknown>> = {};
  const schemas: Record<string, unknown> = {};
  const component = (name: string, value: z.ZodType) => {
    const prefix = '#/components/schemas/' + name;
    schemas[name] = JSON.parse(
      JSON.stringify(schema(value), (k, v: unknown) =>
        k === '$ref' && typeof v === 'string' && v.startsWith('#') ? prefix + v.slice(1) : v,
      ),
    );
    return { $ref: prefix };
  };
  const record = component('CloudRecord', restored);
  for (const { method, path } of app.routes) {
    if (method === 'ALL' || path.includes('*')) continue;
    // Clients find these through OAuth metadata, not through this document.
    if (/^\/(oauth|\.well-known)\//.test(path)) continue;
    const key = path.replace(/:(\w+)/g, '{$1}').replace(/\/$/, '');
    const op = method + ' ' + key;
    const operations = (paths[key] ??= {});
    const operationId =
      method.toLowerCase() + key.replace(/[{}]/g, '').replaceAll('/', '_').replaceAll('-', '_');
    const parameters: unknown[] = Array.from(path.matchAll(/:(\w+)/g), (m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    if (method === 'GET')
      for (const name of queries[key] ?? [])
        parameters.push({
          name,
          in: 'query',
          ...(key === '/v1/me/records' && name === 'type' ? { required: true } : {}),
          schema: { type: 'string' },
        });
    const graph = method === 'GET' ? graphQueries[key] : undefined;
    if (graph)
      for (const [name, field] of Object.entries(graph.shape))
        parameters.push({ name, in: 'query', schema: schema(field as z.ZodType) });
    const world = method === 'GET' ? worldQueries[key] : undefined;
    if (world)
      for (const [name, field] of Object.entries(world.shape))
        parameters.push({ name, in: 'query', schema: schema(field as z.ZodType) });
    if (op === 'GET /v1/change-sets')
      for (const [name, field] of Object.entries(changeSetQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/memory/index/records')
      for (const [name, field] of Object.entries(indexRecordQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/memory/reindex/jobs')
      for (const [name, field] of Object.entries(reindexQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/me/access-audit')
      for (const [name, field] of Object.entries(accessAuditQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/app/memories')
      for (const [name, field] of Object.entries(appMemoryQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/app/shared')
      for (const [name, field] of Object.entries(sharedQuery.shape))
        parameters.push({ name, in: 'query', required: name === 'type', schema: schema(field) });
    if (op === 'GET /v1/me/proposals')
      for (const [name, field] of Object.entries(proposalQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/records/connector-target') {
      parameters.push(
        {
          in: 'query',
          name: 'source',
          required: true,
          schema: { type: 'string', pattern: '^connector:v1:[a-f0-9]{64}$' },
        },
        { in: 'query', name: 'type', required: true, schema: schema(kind) },
      );
    }
    if (op === 'GET /v1/entities/{id}/graph')
      for (const [name, field] of Object.entries(knowledgeQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/entities/{id}/cluster')
      for (const [name, field] of Object.entries(entityClusterQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    if (op === 'GET /v1/timeline/history')
      for (const [name, field] of Object.entries(historyQuery.shape))
        parameters.push({ name, in: 'query', schema: schema(field) });
    const response = responses[op];
    if (op === 'GET /v1/sync/watch')
      parameters.push(
        { name: 'cursor', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        {
          name: 'waitMs',
          in: 'query',
          schema: { type: 'integer', minimum: 0, maximum: 25000, default: 15000 },
        },
      );
    if (op === 'GET /v1/entities/{id}/duplicates')
      parameters.push(
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
        },
        { name: 'after', in: 'query', schema: { type: 'string', format: 'uuid' } },
      );
    if (op === 'GET /v1/me/entity-references')
      for (const [name, field] of Object.entries(referenceQuery.shape))
        parameters.push({
          name,
          in: 'query',
          required: name === 'zoneId' || name === 'entityId',
          schema: schema(field),
        });
    if (op === 'DELETE /v1/me/app-grants')
      for (const [name, field] of Object.entries(revokeAppGrantsInput.shape))
        parameters.push({ name, in: 'query', required: true, schema: schema(field) });
    if (op === 'GET /v1/memory/evidence') {
      parameters.push(
        {
          name: 'limit',
          in: 'query',
          description: 'Ongoing grants only.',
          schema: { type: 'integer', minimum: 1, maximum: 20 },
        },
        {
          name: 'after',
          in: 'query',
          description: 'Pass next from an ongoing grant page.',
          schema: { type: 'string', format: 'uuid' },
        },
      );
    }
    if (
      key !== '/v1/projections/delta' &&
      key !== '/v1/ai/proposals' &&
      key !== '/v1/projections' &&
      !publicRoutes.has(key) &&
      !key.startsWith('/v1/auth/') &&
      !key.startsWith('/v1/change-sets') &&
      !key.startsWith('/v1/assistant') &&
      !key.startsWith('/v1/me')
    )
      parameters.push({
        in: 'header',
        name: 'X-Zone-Id',
        schema: { type: 'string', format: 'uuid' },
      });
    for (const parameter of parameters as { name: string; description?: string }[]) {
      const meaning = meanings[parameter.name];
      if (meaning) parameter.description ??= meaning;
    }
    const thumbnail = op === 'GET /v1/assets/{hash}/thumbnail';
    const download =
      op === 'GET /v1/copy-run/{hash}' ||
      op === 'GET /v1/assets/{hash}' ||
      op === 'GET /download/{token}';
    if (download)
      for (const name of ['Range', 'If-Range'])
        parameters.push({ in: 'header', name, schema: { type: 'string' } });
    if (op === 'PUT /v1/assets/uploads/{id}/parts/{part}')
      parameters.push({
        in: 'header',
        name: 'X-Part-SHA256',
        schema: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      });
    const body = bodies[op];
    const content = body
      ? { 'application/json': { schema: component(operationId + '_body', body) } }
      : method === 'PUT'
        ? { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
        : null;
    const returnsRecord = [
      'POST /v1/records',
      'GET /v1/records/{id}',
      'PATCH /v1/records/{id}',
      'DELETE /v1/records/{id}',
      'POST /v1/records/{id}/restore',
      'POST /v1/restore',
      'POST /v1/entities/{id}/duplicates',
      'DELETE /v1/entities/{id}/duplicates/{otherId}',
    ].includes(op);
    operations[method.toLowerCase()] = {
      operationId,
      ...words.get(op),
      parameters,
      security: publicRoutes.has(key) ? [] : [{ bearer: [] }],
      ...(content ? { requestBody: { required: true, content } } : {}),
      responses: {
        ...(download
          ? {
              '206': {
                description: 'Single byte range',
                headers: { 'Content-Range': { schema: { type: 'string' } } },
                content: {
                  'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
                },
              },
              '416': { description: 'Invalid or unsatisfiable range' },
              '501': { description: 'Storage does not support this transfer' },
            }
          : {}),
        '2XX': {
          ...(download
            ? {
                content: {
                  'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
                },
              }
            : thumbnail
              ? {
                  content: Object.fromEntries(
                    ['image/jpeg', 'image/png', 'image/webp'].map((type) => [
                      type,
                      { schema: { type: 'string', format: 'binary' } },
                    ]),
                  ),
                }
              : {}),
          description: 'Success',
          ...(op === 'GET /v1/me/records'
            ? {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['items', 'next'],
                      properties: {
                        items: { type: 'array', items: record },
                        next: { type: ['string', 'null'] },
                        zones: schema(joinedZones),
                        checkpoints: {
                          type: 'object',
                          additionalProperties: { type: 'string', pattern: '^[0-9a-f]{32}$' },
                        },
                        latest: {
                          type: 'object',
                          additionalProperties: { type: 'integer', minimum: 0 },
                        },
                      },
                    },
                  },
                },
              }
            : {}),
          ...(op === 'GET /v1/entities/{id}/duplicates'
            ? {
                content: {
                  'application/json': {
                    schema: component(
                      'DuplicatePage',
                      z.object({ items: z.array(duplicateCandidate), next: uuid.optional() }),
                    ),
                  },
                },
              }
            : {}),
          ...(op === 'GET /v1/me/entity-references'
            ? {
                content: {
                  'application/json': { schema: component('ReferencePage', referencePage) },
                },
              }
            : {}),
          ...(graph
            ? {
                content: {
                  'application/json': { schema: component('EntityGraphPage', entityGraphPage) },
                },
              }
            : {}),
          ...(op === 'GET /v1/me/access-audit'
            ? {
                content: {
                  'application/json': { schema: component('AccessAuditPage', accessAuditPage) },
                },
              }
            : {}),
          ...(op === 'POST /v1/projections/delta'
            ? {
                content: {
                  'application/json': {
                    schema: component('ProjectionDeltaPage', projectionDeltaPage),
                  },
                },
              }
            : {}),
          ...(response
            ? {
                content: {
                  'application/json': { schema: component(operationId + '_response', response) },
                },
              }
            : {}),
          ...(returnsRecord ? { content: { 'application/json': { schema: record } } } : {}),
        },
        '4XX': {
          description: 'Request rejected',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  error: { type: 'string' },
                  ...(op === 'POST /v1/sync'
                    ? {
                        failedIndex: {
                          type: 'integer',
                          minimum: 0,
                          maximum: 9,
                          description:
                            'Zero-based operation position when known. Earlier operations may already be committed.',
                        },
                      }
                    : {}),
                },
              },
            },
          },
        },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Tupa',
      version: '0.1.0',
      description:
        'The API of a Tupa server that you run yourself. Explained at https://dev.tupa.one/api.',
    },
    tags: reference.map(({ name, about }) => ({ name, description: about })),
    paths,
    components: { schemas, securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  };
}
