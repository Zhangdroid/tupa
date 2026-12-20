# Cloud AI adapters

The cloud package offers a streaming interface for user-configured providers.
Its in-process mock and scoped retrieval run without credentials or a network
connection.

## Provider selection

Keep provider, model, and optional base URL in user configuration. Store each
provider's API key separately in the user's credential store. Pass the key
only when executing an approved request for that provider. Use
`aiEndpoint(config)` to show the exact endpoint and pass that same URL as
`approvedEndpoint` after the user authorizes the transfer. That authorization
covers the input and context sent in the particular request.

| Provider               | Transport            | Structured output                     |
| ---------------------- | -------------------- | ------------------------------------- |
| OpenAI                 | Chat Completions SSE | JSON Schema response format           |
| Anthropic              | Messages SSE         | JSON Schema output format             |
| DeepSeek or compatible | Chat Completions SSE | JSON object mode with schema guidance |
| Ollama                 | Native Chat NDJSON   | JSON Schema format                    |
| Mock                   | In process           | Caller-supplied fixture               |

Use the explicit openai-compatible provider with a baseUrl such as http://127.0.0.1:8000/v1 for a local chat completions service. Loopback Ollama and OpenAI-compatible endpoints can use HTTP without cloud credentials. Remote Ollama requires
HTTPS and destination approval. The adapter rejects redirects and uses one
configured provider per request. It never retries a provider request, falls
back, or loads keys from the environment. Keep custom URLs in trusted user
configuration.

## Streaming

Supply `maxTokens` and an optional `AbortSignal` to `streamAI`. Read text as
it arrives. The stream can also yield complete tool proposals, structured
output, token usage, and a finish reason. Usage may be absent. Anthropic input
totals include reported cache creation and cache read tokens.

For structured output, provide a provider JSON Schema and a local `parse`
function that validates the decoded value. Use the `structured` event as the
validated result. Text deltas contain raw model output. A proposed tool call
may precede a structured answer. The adapter exposes proposals and the
application is responsible for validation and authorization of any action.

Protocol references are available for
[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create),
[Anthropic streaming](https://platform.claude.com/docs/en/build-with-claude/streaming),
[DeepSeek JSON mode](https://api-docs.deepseek.com/guides/json_mode/),
and [Ollama streaming](https://docs.ollama.com/capabilities/streaming).

## Grounding

Fetch records through the caller's existing authorization boundary. Pass those
records and the exact zone ID to `retrieveGroundedContext` or
`mockGroundedAnswer`. Retrieval checks the zone again, discards deleted
records, and returns ranked excerpts from a bounded set of text fields.
Citations carry the original record ID and type. The mock joins the excerpts
into an answer and returns an empty answer if there are no matches. Keep
excerpts within the authorized response and obtain explicit approval before
sending them to an external provider.

The tests inject fake fetch responses and use in-process fixtures. They run
without provider credentials.
