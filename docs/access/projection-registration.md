# Registering a personal projection

A projection is reviewed source code deployed by the host. A recipient requests an existing purpose. A manifest cannot register a projector, name a JSON path or enable a zone policy. See [personal views](personal-views.md) for consent, expiry, caching and revocation.

## Define the release

1. Choose a versioned purpose, such as `places.visits.v1`. Document the recipient's use, the subject rule and every field released. Changes to who qualifies, what becomes visible or how a field is interpreted need a fresh purpose and fresh consent. Leave existing reader semantics intact.
2. Add the purpose and its strict full-page schema in `packages/typescript/schemas/src/projections.ts`. Use a strict payload schema without key or revision. Extend the payload with `entryHeader` only at the wire boundary. Add the same page to the delta union in `projection-delta.ts`.
3. Register its source types, output schema and page in `@tupa/schemas/projection-registry`. For a selected linked fact use its existing `LinkedFact` declaration and one live same-zone target label. Ensure writes validate the dependency and the incremental index observes withdrawal, target edits, deletion and restoration. A new join pattern needs a separate reader and invalidation review.
4. Add the pure projector in `server/projections/catalog.ts`. Return undefined for others and unselected facts. Construct allowed fields individually. Never spread a source payload or expose participant IDs, source IDs, hidden counts, arbitrary evidence or other members' shares. The service supplies authorization, opaque keys, revisions, snapshot checks and audit. Registration rejects incomplete catalogs, undeclared sources, reserved header fields and unsafe linked paths.
5. An app may now request this purpose in its manifest. The owner must separately enable policy and a bound subject must grant access. Use `projectionContracts[purpose].page` to validate full responses in clients.

## Acceptance criteria

Add one representative fixture per input type to `server/projections/catalog.test.ts`. Its shared checks cover all purposes and both wire formats, deterministic output, unsupported input, participant isolation, namespace separation and rejection of undeclared output. In `conformance/v1/test_projection_contracts.py` independently specify exactly what an authorized reader sees and verify policy withdrawal. Keep these expectations independent of the TypeScript registry.

Also test purpose-specific omissions, invisible edits, partial pages, concurrent edits, delta removal, scoped authorization and revocation. A valid field containing the wrong person's data still passes schema validation. Review the projector and negative cases together.

Run `pnpm check`, `pnpm test` and `pnpm test:contract` on disposable hosts. A new purpose needs to pass the same full and incremental checks. No extra query parameters, credential types or provider-specific source rules should be necessary.
