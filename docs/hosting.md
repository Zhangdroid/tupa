# Self-hosting and future managed hosting

Tupa starts as a complete self-hosted backend. A user can run, back up, restore, extend and leave it without a Tupa-operated service. The value of a future managed offering would be provisioning, updates, backups, storage, inference and support. The same backend and open formats should serve both paths.

## Boundaries in the code today

The operator controls the authoritative copy of shared data. The service can run on a computer, a NAS or a cloud provider. CloudKit was used in an early Trip prototype. No Apple account or specific cloud vendor is required.

Resource limits protect an installation's capacity. For example, the object quota below limits stored bytes. It must never become a subscription requirement to create another trip or save another book.

- A host constructs [services](../server/core/extensions.ts) with its own metadata store, object namespace, schemas, model profiles and credentials. [The HTTP app](../server/api/app.ts) takes an installation's platform as an argument. No global current account or model selection is required.
- The [host extension](extensions.md) accepts an optional `policy`. `initialQuotaBytes` sets the initial object quota for new users. It defaults to 1 GiB. Existing accounts retain their stored quotas. `authorizeTask` can deny an invocation before executing it, including jobs, embeddings and chat. It receives the profile alias, task ID and whether the destination is remote. It receives no prompt, extracted content or credential. Omitting this policy keeps the existing self-hosted behavior.
- [Isolation tests](../server/core/extensions.test.ts) instantiate separate databases and file roots with the same email and model alias. They check token rejection, data visibility, storage quotas and independent inference permissions. A zone is a sharing boundary inside an installation. A zone is not a hosted customer boundary.
- [Archives](cloud-archive.md) move records and original files between installations. Rebuild derived indexes after a move. Archives do not transfer passwords, grants or sessions. A complete move must account for every zone and re-establish access on the destination.

## When a managed service is justified

Start with logically isolated installations for each customer or household. Share compute only where the runtime can enforce isolation. A separate provisioning service would own subscription state and map verified identities to installations. Resolve this mapping on the server. Never trust an arbitrary tenant header or client-selected database, model secret or bucket. Store separate credentials and namespace every cache, vector index, object, job and backup. Use a separate tenant installation administrator inside each boundary.

Run the same application code with managed adapters. Add durable metering, admission control, hard inference budgets, backups and recovery drills before taking paid traffic. The current quota and pre-call hook are integration points only. They do not implement billing, distributed reservations, SSO or multi-tenant routing. A shared SQL database would require a separate isolation design and review.

Keep account provisioning, payments, trials and invoices outside the sync protocol. Customers must be able to export their data and restore it locally. A hosted outage must not prevent a self-hosted deployment from starting or continuing to work.

Before public distribution, choose a license and document third-party notices. The repository's current visibility and licensing are separate decisions from the technical hosting model.
