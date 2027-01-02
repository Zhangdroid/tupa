/**
 * What each request is for, in words. `/openapi.json` takes its tags, summaries and descriptions from
 * here, and dev.tupa.one its reference. A test fails when a route has no words or words have no route.
 */
export interface ReferenceGroup {
  name: string;
  about: string;
  /** Guides in `docs` that explain the whole. */
  guides?: string[];
  /** A summary, or a summary and what else a caller has to know. */
  requests: Record<string, string | [summary: string, description: string]>;
}

export const reference: ReferenceGroup[] = [
  {
    name: 'Records',
    about:
      'Everything a person keeps is a record: a note, a photo, a trip, a receipt. A record has a type, a payload and a history, and lives in one zone.',
    guides: ['data/protocol', 'data/history'],
    requests: {
      'POST /v1/records': [
        'Create a record',
        'Send a type and a payload. With your own `id` and `op`, both UUIDv7, the request can be repeated safely after a lost answer.',
      ],
      'GET /v1/records': [
        'List records',
        'Live records of the zone. Filter by type, words, dates or place, and pass `next` as `offset` for more.',
      ],
      'GET /v1/records/{id}': 'Read a record',
      'PATCH /v1/records/{id}': [
        'Change a record',
        'Send only what changes in `patch`, and names to remove in `unset`. Fields merge one by one, so edits of two devices do not overwrite each other. To refuse a change of something that moved on, send the `updatedAt` you saw as `expected`.',
      ],
      'DELETE /v1/records/{id}': [
        'Delete a record',
        'The record is marked as deleted and can be brought back. Its history stays.',
      ],
      'GET /v1/records/{id}/history': 'List earlier versions of a record',
      'POST /v1/records/{id}/restore': [
        'Bring back an earlier version',
        'Send the `seq` of the version. The old content becomes a new version, so this can be undone too.',
      ],
      'GET /v1/records/{id}/related': 'List what a record is linked to',
      'GET /v1/search': [
        'Search records by words',
        'Looks for the words in `q`, in any language. For questions in a full sentence, use the memory search.',
      ],
      'GET /v1/timeline': 'List records by the time they happened',
      'GET /v1/timeline/history': 'List what happened, with every version',
      'POST /v1/timeline/history': 'List what happened across several zones',
      'GET /v1/schemas': 'List the record types',
      'GET /v1/schemas/{type}': 'Read the JSON Schema of a type',
      'POST /v1/import': [
        'Import a small file',
        'Reads a mail (`eml`), a calendar (`ics`), contacts (`vcard`), Markdown or JSON, and makes up to 10 records of it.',
      ],
      'POST /v1/restore': [
        'Restore one record from an archive',
        'Needs a login session. Keeps the ID and the clocks of the archived record.',
      ],
      'GET /v1/records/connector-target': [
        'Find the record that a connector made',
        'A connector looks up its own earlier import by its `source`, so that it never imports twice.',
      ],
    },
  },
  {
    name: 'Sync',
    about:
      'An app keeps a copy on the device, writes to it at once and exchanges changes when it can. Each zone has one ordered list of changes and one cursor.',
    guides: ['data/protocol', 'sync/offline', 'sync/sync-watch'],
    requests: {
      'GET /v1/sync': [
        'Ask for changes',
        'Everything after `cursor`, in order. Account sessions can request `checkpoint=1` and then send `checkpoint=<saved cursor>.<mark>`. Save the page, cursor and mark atomically. Repeat while `hasMore` is true.',
      ],
      'POST /v1/sync': [
        'Send changes',
        'Up to 10 changes, each with its own `op`. The same `op` sent again returns the first answer and changes nothing. A session can include its saved `checkpoint` to reject a different history before the batch starts.',
      ],
      'GET /v1/sync/watch': [
        'Wait for changes',
        'Answers as soon as something is new, or after `waitMs`. It says only that there is something, so ask for the changes afterwards.',
      ],
    },
  },
  {
    name: 'Zones and people',
    about:
      'A zone is the border for sync and sharing. Everyone has a personal zone. A trip with friends is a zone of its own, and people join it with a link.',
    guides: ['access/zone-members'],
    requests: {
      'GET /v1/zones': 'List your zones',
      'POST /v1/zones': 'Create a zone',
      'PUT /v1/zones/{id}': [
        'Create a zone with your own ID',
        'For a zone that was started offline. Repeating it with the same name changes nothing.',
      ],
      'POST /v1/zones/{id}/invites': 'Make a link that lets someone join',
      'GET /v1/zones/{id}/invites': 'List open invitations',
      'DELETE /v1/zones/{id}/invites/{invite}': 'Withdraw an invitation',
      'POST /v1/join/preview': [
        'See what a link leads to',
        'Works without an account, so that people know what they are asked to join.',
      ],
      'POST /v1/join': 'Join a zone with a link',
      'GET /v1/zones/{id}/members': 'List who is in a zone',
      'GET /v1/zones/{id}/members/{user}/photo': 'Read the photo of a member',
      'PATCH /v1/zones/{id}/members/{user}': 'Change what a member may do',
      'DELETE /v1/zones/{id}/members/{user}': 'Remove a member, or leave',
    },
  },
  {
    name: 'Files',
    about:
      'A file is named by the SHA-256 of its bytes and never changes. Upload it first, then point to it from a record with `assetId`.',
    guides: ['data/cloud-assets', 'data/thumbnails', 'sync/offline-assets'],
    requests: {
      'GET /v1/assets/capabilities': 'Ask how large files may be',
      'PUT /v1/assets/{hash}': [
        'Upload a file',
        'Send the raw bytes, up to 32 MiB. The server checks them against the hash in the address.',
      ],
      'GET /v1/assets/{hash}': 'Download a file',
      'DELETE /v1/assets/{hash}': [
        'Remove a file',
        'Answers 409 while a record, or an earlier version of one, still points to it.',
      ],
      'GET /v1/assets': 'List files',
      'POST /v1/assets/{hash}/downloads': [
        'Make a download link',
        'The link works for 15 minutes without signing in, for example for a video player.',
      ],
      'GET /download/{token}': 'Download with a link',
      'PUT /v1/assets/{hash}/thumbnail': 'Add a small copy of a picture',
      'GET /v1/assets/{hash}/thumbnail': 'Read the small copy',
      'POST /v1/assets/uploads': [
        'Begin a large upload',
        'For files over 32 MiB, on storage that allows it. Send the parts in any order.',
      ],
      'GET /v1/assets/uploads/{id}': 'See which parts have arrived',
      'PUT /v1/assets/uploads/{id}/parts/{part}': 'Send one part',
      'POST /v1/assets/uploads/{id}/complete': 'Put the parts together',
      'DELETE /v1/assets/uploads/{id}': 'Give up a large upload',
    },
  },
  {
    name: 'Memory',
    about:
      'Finds the records that answer a question and names them as sources. It never sends anything to a model by itself.',
    guides: ['memory/search', 'memory/context', 'access/app-grants'],
    requests: {
      'POST /v1/memory/context': [
        'Get what an assistant should know',
        'Returns the records that matter for a question, and says when there are none. `text` holds them ready for a system prompt.',
      ],
      'POST /v1/memory/search': [
        'Search with a question',
        'Understands days such as “tomorrow” in the given time zone, and returns the passages that match.',
      ],
      'GET /v1/memory/status': 'See how far the index is',
      'POST /v1/memory/process': [
        'Advance the index',
        'Servers run this automatically. Budget waits appear as deferred, separate from failed records.',
      ],
      'GET /v1/memory/evidence': [
        'Read what was shared with an app',
        'For the token of an app grant. It opens exactly the values that the owner chose, and nothing else.',
      ],
      'POST /v1/memory/reindex': 'Index a zone again at once',
      'POST /v1/memory/reindex/jobs': 'Index a zone again in the background',
      'GET /v1/memory/reindex/jobs': 'List indexing jobs',
      'GET /v1/memory/reindex/jobs/{id}': 'Read an indexing job',
      'DELETE /v1/memory/reindex/jobs/{id}': 'Cancel an indexing job',
      'POST /v1/memory/reindex/jobs/{id}/resume': 'Continue a failed indexing job',
      'GET /v1/memory/index/records': 'List records that could not be indexed',
      'POST /v1/memory/index/records/retry': 'Try those records again',
    },
  },
  {
    name: 'People, places and links',
    about:
      'A person, a place, an organization or an event is a record that others point to. These requests follow the links between them.',
    guides: ['data/entities'],
    requests: {
      'GET /v1/entities/{id}/graph': 'Follow links over several steps',
      'GET /v1/entities/{id}/relations': 'List the links of one entity',
      'GET /v1/entities/{id}/timeline': 'List what happened with someone or somewhere',
      'GET /v1/entities/{id}/identity': 'See which contacts belong to a person',
      'GET /v1/entities/{id}/cluster': 'See everything known to be the same',
      'POST /v1/entities/duplicates/preview': 'Look for duplicates before saving',
      'GET /v1/entities/{id}/duplicates': 'List possible duplicates',
      'POST /v1/entities/{id}/duplicates': 'Say that two are the same',
      'DELETE /v1/entities/{id}/duplicates/{otherId}': 'Take that back',
      'POST /v1/me/entity-references': [
        'Link the same person in two zones',
        'The link is private to you. Nobody in either zone sees it.',
      ],
      'GET /v1/me/entity-references': 'List your private links',
      'DELETE /v1/me/entity-references/{id}': 'Remove a private link',
      'POST /v1/me/people/graph': 'Follow a person across your zones',
      'POST /v1/me/people/isolation': 'Keep a person out of such views',
    },
  },
  {
    name: 'Apps',
    about:
      'An app declares its record types and what else it needs. The owner installs it, and it gets a credential that reaches exactly that.',
    guides: ['build/app-data', 'build/app-kit', 'build/app-readiness'],
    requests: {
      'GET /v1/app': [
        'Ask what this app may do',
        'For the credential of an app. Call it first to learn the zone, the types and the permissions.',
      ],
      'GET /v1/app/shared': 'Read records of another app',
      'GET /v1/app/memories': 'Read facts learned from the records',
      'GET /v1/me/apps': 'List installed apps',
      'PUT /v1/me/apps/{appId}': 'Install or update an app',
      'DELETE /v1/me/apps/{appId}': [
        'Uninstall an app',
        'Its credentials end. The records stay, because they belong to the person.',
      ],
      'POST /v1/me/apps/{appId}/credentials': [
        'Give an app a credential',
        'The token is shown once. It is tied to one zone and to the declared types.',
      ],
      'DELETE /v1/me/apps/{appId}/credentials/{id}': 'End a credential',
      'POST /v1/me/apps/{appId}/migrate': 'Move records to a new version of a type',
      'GET /v1/me/app-manifests': 'List the built-in apps and what they need',
    },
  },
  {
    name: 'Changes by an assistant',
    about:
      'An assistant proposes, the person decides. Nothing is saved before that, and everything that was applied can be undone.',
    guides: ['memory/assistant-tools', 'memory/proposals'],
    requests: {
      'GET /v1/change-sets': 'List proposed changes',
      'GET /v1/change-sets/{id}': 'Read a proposed change',
      'POST /v1/change-sets/{id}/apply': [
        'Save a proposed change',
        'All of its records are saved together, or none of them.',
      ],
      'POST /v1/change-sets/{id}/dismiss': 'Turn a proposed change down',
      'POST /v1/change-sets/{id}/undo': 'Undo a saved change',
      'POST /v1/me/proposal-grants': [
        'Let an agent suggest edits to one record',
        'The agent can neither read the record nor change it.',
      ],
      'GET /v1/me/proposal-grants': 'List such permissions',
      'DELETE /v1/me/proposal-grants/{id}': 'End such a permission',
      'POST /v1/ai/proposals': [
        'Suggest an edit',
        'For the token of a proposal grant. Repeating a `requestId` returns the same receipt.',
      ],
      'GET /v1/me/proposals': 'List suggested edits',
      'GET /v1/me/proposals/{id}': 'Compare a suggested edit with the record',
      'POST /v1/me/proposals/{id}/approve': 'Accept a suggested edit',
      'POST /v1/me/proposals/{id}/reject': 'Turn a suggested edit down',
      'POST /v1/me/proposals/{id}/undo': 'Undo an accepted edit',
      'POST /v1/me/proposals/preview': 'Compare several suggested edits',
      'POST /v1/me/proposals/review': 'Decide on several suggested edits',
    },
  },
  {
    name: 'Assistant and models',
    about:
      'The assistant inside the apps uses the key of the person. Models that the operator set up are separate. Without either, everything else still works.',
    guides: ['memory/assistant', 'memory/cloud-ai'],
    requests: {
      'GET /v1/assistant': 'See whether the assistant is set up',
      'PUT /v1/assistant/agreement': [
        'Agree to the model of the server, or refuse it',
        'A server can bring along a model that another company runs. Nothing is sent there before the person agrees.',
      ],
      'PUT /v1/assistant/settings': 'Choose a provider and a model',
      'DELETE /v1/assistant/settings': 'Turn the assistant off and forget the key',
      'GET /v1/assistant/models': 'List models to choose from',
      'POST /v1/assistant/questions': [
        'Ask the assistant',
        'The answer arrives piece by piece as server-sent events.',
      ],
      'GET /v1/assistant/conversations': 'List conversations',
      'GET /v1/assistant/conversations/{id}': 'Read a conversation',
      'DELETE /v1/assistant/conversations/{id}': 'Delete a conversation',
      'GET /v1/assistant/understanding': 'Ask whether a sentence can fill a form',
      'POST /v1/assistant/understanding': 'Turn a sentence into the fields of a form',
      'GET /v1/ai/background': 'Check background AI reservations and monthly limits',
      'GET /v1/ai/models': 'List models of this server',
      'POST /v1/ai/plan': [
        'See what a request would send',
        'Names the model and where it runs, before anything leaves the server. A model elsewhere needs the `fingerprint` of this answer as approval.',
      ],
      'POST /v1/ai/invoke': 'Run a model',
      'POST /v1/ai/preview': [
        'See which records a question would use',
        'Finds and cites them without asking a model.',
      ],
    },
  },
  {
    name: 'Sign-in',
    about:
      'People sign in with a password or a passkey. Programs use a personal token instead, see Account.',
    guides: ['access/cloud-auth', 'access/shared-sign-in'],
    requests: {
      'POST /v1/auth/register': [
        'Create an account',
        'Open only for the first account, with an invitation, or where the operator allows it.',
      ],
      'POST /v1/auth/login': 'Sign in with a password',
      'POST /v1/auth/refresh': [
        'Renew a session',
        'An access token lasts 15 minutes. A refresh token works once and comes back as a new one.',
      ],
      'POST /v1/auth/logout': 'Sign out',
      'POST /v1/auth/device': [
        'Share the sign-in with other apps of the device',
        'The device key replaces the refresh token, and every Tupa app on the device can use it.',
      ],
      'POST /v1/auth/device/session': 'Get a session from the device key',
      'POST /v1/auth/device/pair': 'Show a code for another device',
      'POST /v1/auth/device/preview': [
        'See whose code it is',
        'Names the account behind a code before someone signs in to it, because a stranger could have sent it.',
      ],
      'POST /v1/auth/device/claim': 'Sign in with the code of another device',
      'GET /v1/auth/setup': 'Ask whether a new server waits for its owner',
      'POST /v1/auth/setup': 'Make the link for the first account',
      'POST /v1/auth/invites': 'Invite someone to this server',
      'POST /v1/auth/verify/request': 'Ask for a mail that confirms the address',
      'POST /v1/auth/verify': 'Confirm a mail address',
      'POST /v1/auth/reset/request': 'Ask for a mail to set a new password',
      'POST /v1/auth/reset': 'Set a new password',
      'POST /v1/auth/recovery-codes': 'Make recovery codes',
      'POST /v1/auth/recover': 'Sign in with a recovery code',
      'GET /v1/auth/passkeys': 'List passkeys',
      'POST /v1/auth/passkeys/register/options': 'Begin to add a passkey',
      'POST /v1/auth/passkeys/register/verify': 'Finish adding a passkey',
      'POST /v1/auth/passkeys/signup/options': 'Begin an account with a passkey',
      'POST /v1/auth/passkeys/signup/verify': 'Finish an account with a passkey',
      'POST /v1/auth/passkeys/login/options': 'Begin to sign in with a passkey',
      'POST /v1/auth/passkeys/login/verify': 'Finish signing in with a passkey',
      'POST /v1/auth/passkeys/policy': 'Require a passkey and a password',
      'POST /v1/auth/passkeys/remove': 'Remove a passkey',
      'POST /v1/auth/passkeys/recover': 'Get back into a two-step account',
    },
  },
  {
    name: 'Account',
    about: 'The person behind a session: name, photo, settings, devices and tokens for programs.',
    guides: ['access/cloud-auth'],
    requests: {
      'POST /v1/me/tokens': [
        'Make a personal token',
        'For scripts and other programs. Needs a login session. Choose `read` or `write`. The token is shown once.',
      ],
      'GET /v1/me/tokens': 'List personal tokens',
      'DELETE /v1/me/tokens/{id}': 'End a personal token',
      'GET /v1/me': 'Read your account',
      'PATCH /v1/me': 'Change your name',
      'DELETE /v1/me': [
        'Delete your account',
        'Erases everything it owns, for good. Needs a recent sign-in.',
      ],
      'GET /v1/me/settings': 'Read your preferences',
      'PATCH /v1/me/settings': [
        'Change your preferences',
        'Language, colors, units and so on. Every app of the person follows them.',
      ],
      'GET /v1/me/photo': 'Read your photo',
      'PUT /v1/me/photo': 'Set your photo',
      'DELETE /v1/me/photo': 'Remove your photo',
      'POST /v1/me/password': 'Set or change your password',
      'GET /v1/me/devices': 'List your devices',
      'DELETE /v1/me/devices/{id}': 'Sign a device out',
      'GET /v1/me/sessions': 'List your sessions',
      'DELETE /v1/me/sessions/{id}': 'End a session',
      'GET /v1/me/audit': 'List what changed in your account',
    },
  },
  {
    name: 'Permissions',
    about:
      'Who can open what, and who did. An owner shares single values with another app, sees every access and can end it at once.',
    guides: ['access/app-grants', 'access/authorizations', 'access/access-audit'],
    requests: {
      'GET /v1/me/authorizations': 'List everything that has access',
      'POST /v1/me/authorizations/revoke': 'End all access of one app',
      'POST /v1/me/authorizations/impact': 'See what ending it would stop',
      'PUT /v1/me/connections/{appId}': [
        'Change what a connected assistant may do',
        'Replaces everything it may read and edit. It stays signed in, until the same day as before.',
      ],
      'GET /v1/me/access-audit': 'List who read what, and when',
      'GET /v1/me/app-grants/policies': 'List values that can be shared as they change',
      'POST /v1/me/app-grants/preview': 'See what a rule would share',
      'POST /v1/me/app-grants': [
        'Share single values with an app',
        'Either chosen values at their present state, or one field of all matching records. The token is shown once.',
      ],
      'GET /v1/me/app-grants': 'List such grants',
      'DELETE /v1/me/app-grants': 'End all grants of an app in a zone',
      'DELETE /v1/me/app-grants/{id}': 'End one grant',
      'POST /v1/me/memory-rules': [
        'Let the server learn facts from notes',
        'A model that the owner names here reads the notes of one zone and keeps short facts with their source.',
      ],
      'GET /v1/me/memory-rules': 'List such rules',
      'DELETE /v1/me/memory-rules/{id}': 'End a rule and forget its facts',
      'POST /v1/me/memory-rules/{id}/retry': 'Run a failed rule again',
      'POST /v1/me/personal-memories/query': 'Read the learned facts',
      'DELETE /v1/me/personal-memories/{id}': 'Forget one fact',
    },
  },
  {
    name: 'Everything you keep',
    about: 'One place that shows all of it, from every app, with its size, a bin and an eraser.',
    guides: ['data/inventory'],
    requests: {
      'GET /v1/me/data': 'Count everything you keep',
      'POST /v1/me/data/records': [
        'List it, from all zones',
        'Use `duplicates` with `records` for repeated file content or `zones` for copies in distinct owned zones. Matches are counted after filters and before pagination.',
      ],
      'POST /v1/me/data/bin': 'List what was deleted',
      'POST /v1/me/data/erase': [
        'Erase deleted things for good',
        'Removes the records, their history and files that nothing else uses. This can’t be undone.',
      ],
      'GET /v1/me/records': 'List records of one type from all zones',
      'GET /v1/storage': 'See how much space is used',
    },
  },
  {
    name: 'Share with another server',
    about:
      'A guest stays on their own server and gets a credential for one zone here. Views release only a person’s own part of what a group shares.',
    guides: ['access/cloud-sharing', 'access/personal-views'],
    requests: {
      'POST /v1/shares': 'Invite a guest from another server',
      'GET /v1/shares': 'List guests and open invitations',
      'POST /v1/shares/claim': 'Accept an invitation as a guest',
      'POST /v1/shares/{id}/approve': 'Let the guest in',
      'POST /v1/shares/{id}/grants': 'Open another zone to a guest',
      'DELETE /v1/shares/{id}/grants/{zone}': 'Close a zone to a guest',
      'DELETE /v1/shares/{id}': 'Remove a guest',
      'GET /v1/shared': 'List the zones a guest can open',
      'DELETE /v1/shared': 'Leave as a guest',
      'POST /v1/me/bindings': 'Say which person of a zone you are',
      'GET /v1/me/bindings': 'List such ties',
      'POST /v1/me/bindings/{id}/accept': 'Confirm a tie',
      'DELETE /v1/me/bindings/{id}': 'Remove a tie',
      'POST /v1/shared/bindings/{id}/prove': 'Confirm a tie as a guest',
      'POST /v1/me/projection-policy': 'Allow a kind of view in a zone',
      'GET /v1/me/projection-policy': 'List allowed kinds of views',
      'POST /v1/me/projection-grants': 'Give an app your own part',
      'GET /v1/me/projection-grants': 'List such views',
      'DELETE /v1/me/projection-grants/{id}': 'End a view',
      'GET /v1/projections': 'Read a view',
      'POST /v1/projections/delta': 'Read what changed in a view',
    },
  },
  {
    name: 'The world outside',
    about:
      'Photos, places, weather and exchange rates, asked for by the server so that apps need no keys. A source that is not set up is left out.',
    guides: ['build/extensions'],
    requests: {
      'GET /v1/world': 'Ask which sources there are',
      'GET /v1/world/places': 'Find a place by name',
      'GET /v1/world/photos': 'Find a photo of a place',
      'POST /v1/world/photos/used': 'Tell the photographer’s service that a photo is used',
      'GET /v1/world/weather': 'Read the weather of a place',
      'GET /v1/world/weather/days': 'Read the weather of past or far days',
      'GET /v1/world/rates': 'Read exchange rates',
      'GET /v1/world/flights': 'Find a flight by its number',
      'GET /v1/world/landmark': 'Read about a sight',
      'POST /v1/world/page': 'Fetch a page of the public web to keep it',
    },
  },
  {
    name: 'Server',
    about: 'The server itself: whether it answers, how it is doing and who uses it.',
    guides: ['operate/setup'],
    requests: {
      'GET /health': 'Check that the server answers',
      'GET /openapi.json': 'Read this reference as OpenAPI',
      'POST /mcp': [
        'Connect an assistant',
        'The Model Context Protocol over Streamable HTTP. The AI tools page lists what an assistant can call.',
      ],
      'GET /v1/copies': 'See where owned records and originals are stored',
      'POST /v1/copies': 'Preview or confirm a backup rule',
      'GET /v1/copy-run': 'Read the selected changes as a backup runner',
      'GET /v1/copy-run/{hash}': 'Read one selected original as a backup runner',
      'POST /v1/copy-run': 'Report backup progress or a verified restore',
      'GET /v1/me/server/backups': [
        'Read the backup plan',
        'Independent schedules, checks and restore drills. Administrators only.',
      ],
      'POST /v1/me/server/backups': [
        'Manage backup jobs',
        'Change a schedule or queue work for a preconfigured destination. Requires an administrator session and an opted-in operator.',
      ],
      'GET /v1/me/server/recovery': [
        'Check backup freshness',
        'Last backup and restore drill for administrators.',
      ],
      'POST /v1/me/server/check': [
        'Check storage',
        'Test storage and sample files without including personal data. Administrators only.',
      ],
      'GET /v1/me/server': [
        'See how the server is doing',
        'Space, services and problems. Only for its administrator.',
      ],
      'GET /v1/me/problems': [
        'See what broke',
        'Errors and crashes of the apps and the server, the same one counted together. Only for its administrator.',
      ],
      'POST /v1/me/problems': [
        'Report what broke in an app',
        'Says where in the code, never what someone was doing. Send a few at once and rarely.',
      ],
      'DELETE /v1/me/problems/{id}': 'Take a problem off the list until it happens again',
      'GET /v1/me/people': 'List who has an account',
      'GET /v1/me/people/{id}/photo': 'Read the photo of a person',
      'DELETE /v1/me/people/{id}': 'Remove an account',
    },
  },
];

/** Query parameters that mean the same in every request. */
export const parameters: Record<string, string> = {
  q: 'Words to look for.',
  type: 'Only records of this type, such as `tupa.note`.',
  source: 'Only records that came from this source.',
  tag: 'Only records with this tag.',
  folder: 'Only what lies in this folder.',
  from: 'From this day or moment on.',
  to: 'Before this day or moment.',
  lat: 'With `lng` and `km`: only what is near this point.',
  lng: 'Longitude of that point.',
  km: 'Distance from that point.',
  deleted: '`1` lists deleted records instead.',
  offset: 'Where to go on. Pass `next` of the page before.',
  limit: 'How many to return.',
  after: 'Where to go on. Pass `next` of the page before.',
  cursor: 'The last change you have. Begin with 0.',
  before: 'Only what is older than this number.',
  waitMs: 'How long to wait at most, in milliseconds.',
  'X-Zone-Id': 'The zone to work in. Without it, your personal zone.',
};
