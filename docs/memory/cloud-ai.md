# Optional AI

This guide is about models that the operator of a server sets up. For the assistant that people talk to inside the apps, with their own key, see [the assistant](assistant.md).

A new installation works without a model. Agents can already use the authorized MCP tools. Model inference is independent and only runs on explicit input from an owner session. The retrieval preview never sends records to a model.

For background processing see [memory](search.md). OCR, image interpretation, embedding, transcription and speech are separate [task contracts](../../server/ai/capabilities.ts). Connecting chat alone never authorizes library analysis.

## Choose a shortcut

Use [.env.example](../../.env.example) as a template for a private root `.env`. Set `TUPA_AI` and only the matching key. An agent can check the required names with `node scripts/start.mjs local --ai anthropic --plan --json`. Never paste a secret in chat, a CLI argument or a URL.

| TUPA_AI   | What you need                                                           |
| --------- | ----------------------------------------------------------------------- |
| off       | Nothing. This overrides existing advanced profiles too.                 |
| local     | Ollama on the same host with `qwen2.5:1.5b` installed. No provider key. |
| openai    | `OPENAI_API_KEY`                                                        |
| anthropic | `ANTHROPIC_API_KEY`                                                     |
| deepseek  | `DEEPSEEK_API_KEY`                                                      |

Tupa chooses the [protocol and model](../../server/ai/config.ts). Override the model ID with `TUPA_AI_MODEL` when needed. The shortcut exposes one chat profile called `default`. Hosted requests can incur charges. Local inference needs CPU, RAM and disk. Use locally installed weights and disable cloud routing in the runtime for offline use.

- **Local**. Start Ollama, verify the installed model with `ollama list` and if needed approve a download with `ollama pull qwen2.5:1.5b`. Restart Tupa after editing `.env`.
- **NAS**. With `TUPA_AI=local`, `node scripts/start.mjs nas --apply` starts a local-only Ollama container beside Tupa. Download weights separately with `docker compose --profile local-ai exec model ollama pull qwen2.5:1.5b`. Use the same profile when stopping both containers. For a Docker-only host add `--profile local-ai` to the Compose command. Direct Compose reads the named environment variables in [compose.yaml](../../compose.yaml). Keep unrelated keys out of that environment.
- **Cloudflare**. A new guided deployment sends only the chosen AI settings plus installation secrets as Worker secrets. Changes to the local file do not update a running Worker. For an existing Worker, verify the account and use `pnpm exec wrangler secret put OPENAI_API_KEY --config server/wrangler.generated.json` privately, then set `TUPA_AI` to `openai` with the same command. Substitute the appropriate names for another provider. Disable AI by setting `TUPA_AI` to `off`. Remove unused provider secrets separately. A Worker cannot use the local shortcut.

## A small model at Cloudflare

A server on Cloudflare can answer [the assistant](assistant.md) and read the sentence that fills a form with [Workers AI](https://developers.cloudflare.com/workers-ai/), in the same account and without a key. Setup asks for it once. Set `TUPA_CLOUDFLARE_AI=on` for the installation, or for every run of `scripts/deploy.mjs`. For an existing guided installation, add `"ai": { "binding": "AI" }` to `server/wrangler.generated.json` and deploy again. Remove it to turn the model off.

- It is used for nothing else. Search and memory never send it anything. A person's own model comes first, and somebody who has chosen one never gets this one instead.
- A question goes to Cloudflare together with the conversation and the records that it needs. A sentence goes there with what the form needs to know, such as the days and people of a trip. Cloudflare [does not train on them](https://developers.cloudflare.com/workers-ai/platform/data-usage/). Each person is [asked first](assistant.md#before-the-model-of-the-server-gets-anything), and can turn it off in the settings.
- An account has 10,000 free neurons a day, shared by all its Workers. [Beyond that](https://developers.cloudflare.com/workers-ai/platform/pricing/) a free account gets errors and a paid one is charged. A sentence takes about 8, measured with Trip, and a question about 200, which makes some 35 questions a day. Tupa counts what it uses. The assistant stops at 7,000 and says when it goes on, and the sentences stop at 8,000. Then the rules of the app read them until midnight UTC. Change this with `TUPA_CLOUDFLARE_AI_DAILY`. Lower it when other Workers in the account use the allowance too, because Tupa cannot see them.

## Advanced model profiles

For custom endpoints and additional tasks use `TUPA_AI=custom` with `TUPA_MODELS`. If the selector is unset, an existing `TUPA_MODELS` configuration still works. A task describes the input and output. A protocol describes the transport. A profile binds them to a model ID. SDK choice belongs to adapter developers.

## Configure a local model

Start a compatible model server on the machine where Tupa runs. Substitute the model ID it reports. This example uses a streaming chat completions endpoint.

```sh
export TUPA_AI=custom
export TUPA_MODELS='[{"version":1,"id":"desk","protocol":"chat-completions","model":"your-model-id","endpoint":"http://127.0.0.1:8000/v1/chat/completions","tasks":["chat"]}]'
pnpm cloud:dev
```

Loopback always means the server's own network namespace. A Worker cannot reach a Mac mini through localhost. For a separate NAS or container, use a reachable private HTTPS endpoint and approve its exact URL. Configure model bindings on the Worker or pass the environment to the Node process. Keep secrets separate.

| Protocol                  | Expected response                               | Example use                                           |
| ------------------------- | ----------------------------------------------- | ----------------------------------------------------- |
| `chat-completions`        | Chat completions SSE with a terminal marker     | Local inference servers and compatible gateways       |
| `chat-completions-strict` | Chat completions SSE with strict schema support | Models supporting the strict structured-output format |
| `messages`                | Messages SSE                                    | A compatible messages server                          |
| `ollama-chat`             | Newline-delimited JSON                          | A native local chat server                            |

Model aliases and transport protocols are extensible. These rows describe the built-in streaming formats. For an additional protocol, implement the [model adapter](../../server/ai/contracts.ts). The optional [Vercel AI SDK example](../../examples/vercel-ai-sdk) lives outside the default runtime dependencies.

## Discover and invoke

An authenticated administrator session can use `GET /v1/ai/models` to see profiles, enabled tasks, JSON input and output contracts, and whether a remote destination needs approval. A guest or personal access token cannot invoke the operator's models.

Send the following body to `POST /v1/ai/invoke` to use the local profile.

```json
{
  "version": 1,
  "model": "desk",
  "task": "chat",
  "input": {
    "messages": [{ "role": "user", "content": "Summarize this text in one sentence." }],
    "maxTokens": 128
  }
}
```

The response carries version, model alias, task ID and validated output. The HTTP endpoint returns one JSON result. The lower-level streaming API also supports tools and typed output. Neither endpoint automatically selects another model.

For remote inference, present the exact endpoint and input to the user. After approval include that URL as `approvedEndpoint` in the invocation. The server compares it to the operator's configuration. It cannot verify which human reviewed the data. Untrusted request bodies cannot choose new destinations, supply credentials or select plugins.

## Gateways and model hubs

Use `TUPA_MODEL_CREDENTIALS` as a private JSON map keyed by profile alias. Each entry can contain `apiKey` and additional `headers` for authentication or routing. Store this in a secret manager. Never commit it or include credentials in an endpoint URL. Review gateway logging and routing before sending private data.

- [Cloudflare AI Gateway](https://developers.cloudflare.com/changelog/post/2026-05-21-rest-api/) accepts a chat completions endpoint at `https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1/chat/completions`. Supply the appropriate model ID, a scoped inference token in `apiKey` and a `cf-aig-gateway-id` routing header when needed.
- [Hugging Face](https://huggingface.co/docs/huggingface_hub/main/guides/inference) provides a chat endpoint at `https://router.huggingface.co/v1/chat/completions`. Verify that a provider serves the requested model and task. For local weights, choose a compatible runtime for the hardware and model. A model repository alone is not an inference endpoint.
- To add another task, use `defineTask(id, inputSchema, outputSchema, handler)` and enable its ID on the profile. The handler receives task-specific JSON and a context scoped to the chosen model. For example, an embedding task can return a numeric vector without packaging it as chat text.

## Streaming clients

The original TypeScript names are retained as [compatibility presets](../../server/ai/presets.ts). The [service](../../server/ai/service.ts) selects installed adapters by protocol. The built-in HTTP adapter uses [streamAI](../../server/ai/providers.ts), which also accepts legacy configuration. Use `aiEndpoint(config)` to display the exact URL before a direct remote stream.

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

## Review a model request before execution

From an administrator session call `client.planInference(request)` or
`POST /v1/ai/plan`. Submit the invocation's version, model alias, task and
input. This sends the input to your own Tupa host for contract validation.
The built-in planner never calls the model, billing service or execution hook.
It returns the runtime model, protocol, destination class, configured endpoint
if present, remote approval requirement and UTF-8 byte count of the JSON
input. The byte count is not a token or cost estimate.

Keep the exact request and fingerprint private. Show the full input and
destination to the person reviewing it. After approval, submit the original
request to `client.invoke` with `expectedPlan` set to the fingerprint. Remote
calls still require the exact `approvedEndpoint`. JSON key order within input
matters. Any input, profile or task contract change requires new review. A
mismatch returns 409 before model execution. Approval and policy checks
still apply. The fingerprint is a consistency check and grants no authority.

This does not bind a provider's changing implementation, network routing,
credentials or prices. Older servers may reject the extra field. Never
silently drop it or automatically fall back to a different model.

## Match capabilities and count calls locally

`@tupa/sdk/models` supplies optional client helpers. For example, to display
the configured chat models running on the Tupa host's loopback network,
use the approved administrator session to read the catalog.

```ts
import { compatibleModels, checkModelSelection, LocalModelUsage } from '@tupa/sdk/models';

const catalog = await client.models();
const choices = compatibleModels(catalog, 'chat', { destination: 'loopback' });
```

Omit the filter to list every matching destination or specify an exact
`protocol`. The catalog must advertise the task and its input and output
schemas. Results follow catalog order. An empty selection stays empty.
A matching contract does not guarantee availability or policy approval.
Choose an alias explicitly. After `client.planInference(request)`, call
`checkModelSelection(choice, plan)` to reject an unexpected profile, task,
runtime model, protocol, destination, endpoint or approval requirement.
The review and fingerprint checks above still apply. Neither helper
performs inference or automatically falls back.

To track **only calls the app explicitly measures**, create one counter
for the current host origin, account UUID, zone UUID and application ID.

```ts
const scope = { origin: client.homeOrigin, accountId, zoneId, appId: 'example.reader' };
const usage = new LocalModelUsage(scope);
// At the start of an already approved call
const finish = usage.begin(scope, plan);
// After a successful response, pass only the optional numeric token report
finish('success', chatResult.usage);
const summaries = usage.summary(scope);
```

Complete failed or cancelled attempts with `finish('failed')` or
`finish('cancelled')`. Each timer counts once. The in-memory summary groups
outcomes, elapsed milliseconds and token totals by model alias, task,
protocol and destination class. Changing the runtime behind the same alias
can combine different versions. `reports` counts usable token reports.
Missing, malformed or overflowing reports do not contribute to token totals.
Do not use these figures for billing.

Each instance checks its scope on every operation. Pass the current scope
from trusted session state. Call `usage.clear(scope)` before signing out or
switching contexts to discard totals and invalidate pending timers. There
is no automatic persistence or telemetry. Counters retain no prompts,
outputs, endpoint paths, fingerprints, credentials or provider errors.
