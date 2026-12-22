# The assistant inside the apps

Every Tupa app opens the same assistant. It answers from the person's own records in all of their spaces. It cannot change a record by itself: it proposes a list of changes, and the person applies or dismisses it.

It is separate from [server models](cloud-ai.md), which the operator sets in `.env`, and from [MCP](cloud-mcp.md), which lets another product such as ChatGPT read Tupa.

## Turn it on

It is off until a person chooses a model in the settings of any app. Each person on a server makes this choice for themselves. Until then no app shows a button for it.

| Choice    | What it needs                            | Who receives questions and the records they need |
| --------- | ---------------------------------------- | ------------------------------------------------ |
| Anthropic | An API key                               | `api.anthropic.com`                              |
| OpenAI    | An API key                               | `api.openai.com`                                 |
| DeepSeek  | An API key                               | `api.deepseek.com`                               |
| Own model | An address, and a key if it asks for one | That address                                     |

The provider bills the key for each question. A question can lead to several requests, because the model reads records between them.

**Own model.** Ollama and servers with an OpenAI-compatible `/v1/chat/completions` work. The model must support tools. Only the owner of the server can enter an address, because the server itself opens it. The address must use HTTPS, or be on the same machine as the server, such as `http://127.0.0.1:11434`. A server on Cloudflare cannot reach a model on a home computer unless that computer has a public HTTPS address.

## What is stored

- The key is encrypted with a key derived from the server secret (`TUPA_PEPPER`, or the bootstrap secret). The API never returns it. After that secret changes, enter the key again.
- Conversations are saved on the server until the person deletes them. Other people on the server, app credentials and MCP clients cannot read them.
- Logs contain neither questions, answers nor keys.

## API

These routes need a signed-in session. The SDK has them under `client.assistant`.

| Route                                              | Purpose                                                  |
| -------------------------------------------------- | -------------------------------------------------------- |
| `GET /v1/assistant`                                | The current choice, without the key                      |
| `PUT /v1/assistant/settings`                       | Check the key or address with the provider, then save it |
| `DELETE /v1/assistant/settings`                    | Forget the choice and the key                            |
| `GET /v1/assistant/models`                         | Models that the saved key can use                        |
| `GET /v1/assistant/conversations`                  | The latest 100 conversations                             |
| `GET` or `DELETE /v1/assistant/conversations/{id}` | One conversation                                         |
| `POST /v1/assistant/questions`                     | Ask. The answer is a stream of server-sent events        |

An answer starts with `start` and finishes with `end`. Between them come `text`, `tool`, `tool-done` and `change-set`. Closing the connection stops the model, and what it wrote so far is kept. An answer ends after five minutes at the latest. The [schemas](../../packages/schemas/src/assistant.ts) describe every event.

## Add a tool

Tools are in [server/tools](../../server/tools), and the MCP endpoint uses the same ones. A tool either reads or proposes. None of them writes.

A small local model often misses details. In a test with Qwen 2.5 3B it left out the dates of a new trip. Read the list before you save it, and use a larger model for planning.

## Add it to an app

Put `AssistantProvider` from [@tupa/assistant](../../packages/assistant) inside the account provider. `app` is the path of the app, and `onSaved` starts its sync. `AssistantButton` stands left of the avatar and shows nothing until the assistant is set up, `AssistantSection` goes into the settings, and `useOpenRecord` tells it what is on the screen. The [home app](../../apps/home) is the example.
