# Tupa MCP

For a selected time or excerpt, or ongoing access to one approved field such as a book title or an event time, use an [app grant](../access/app-grants.md) with explicit MCP access. It exposes only `list_evidence`. Omit arguments for fixed selections. For ongoing grants, optionally pass `limit` (1–20) and use the returned `next` as `after` on the following page. The broader tools below require a separate credential.

Use the read-only `search_memory` tool for ranked excerpts, appointment evidence and media anchors. It accepts a query, optional day, time zone, type and result limit. The default scope is the current zone. A zone-bound token cannot request all zones. See [memory search](search.md).

Tupa serves Streamable HTTP at `POST /mcp`. The public Trip connector is separate and has no access to cloud records. Use a bearer token from `POST /v1/me/tokens`. Prefer a short-lived read token bound to one zone. Clients must be able to send the Authorization header. OAuth discovery and client registration are not implemented.

Read tools are `search`, `list_records`, `get_record`, `get_related`, `get_timeline`, `find_people`, `find_places`, `list_files` and `get_file`. File tools return metadata only. Use the authenticated HTTP API for bytes.

Only a token explicitly issued with write scope exposes `create_record`, `update_record`, `create_note` and `create_relation`. A regular login session has read-only tools. No model runs in the MCP handler. A connected agent can send results to its own model provider. Treat imported content as untrusted and review any proposed writes.
