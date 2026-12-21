# Conformance

These tests describe how a Tupa server must behave. They use only Python's standard library and never import the server code, so they can check a rewrite in any language.

| Path                                       | What it checks                                                                               |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [v1](v1/README.md)                         | The HTTP and MCP protocol. This is the main suite.                                           |
| [adapters](adapters/README.md)             | Storage, AI task and vector search adapters                                                  |
| [minimal-server](minimal-server/README.md) | A tiny Python server that proves the sync tests do not depend on our own code                |
| `matrix.py`                                | Compares [results across releases](../docs/testing/compatibility-matrix.md)                  |
| `benchmark.py`                             | Measures [HTTP performance](../docs/testing/synthetic-data.md#compare-performance-over-http) |

Run the main suite on Node.js and Workers with `pnpm test:contract`.
