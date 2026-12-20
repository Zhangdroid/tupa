# Tupa Cloud

The personal cloud is a modular, self-hosted backend. Keep business rules independent of Cloudflare and Node. Storage adapters live in server/storage. Source records and original bytes must survive a change of provider. Indexes can be rebuilt. Clients keep local data and sync through the versioned API.

- Preserve zone isolation, append changes atomically, scope temporary links and never log credentials or document contents.
- Keep old versioned records readable. Prefer additive JSON changes. Append migrations for SQL structure changes and never rewrite an applied migration.
- Use platform APIs for simple tasks. Evaluate the maintenance cost of new dependencies. Use established cryptographic primitives.
- Keep third-party model calls opt-in. Tests use fixtures and mocked transports.
- Run pnpm check, pnpm test, node --test scripts/archive.test.mjs and pnpm cloud:roundtrip before releasing. The roundtrip uses only ephemeral local data. Remote deployment is separate.

Keep server features in their named folders. Keep the SDK, record schemas and portal design tokens in packages. Use English throughout the repository and Conventional Commits.
