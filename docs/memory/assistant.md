# The assistant inside the apps

Every Tupa app opens the same assistant. It answers from the person's own records in all of their spaces. It cannot change a record by itself: it proposes a list of changes, and the person applies or dismisses it.

It is separate from [server models](cloud-ai.md), which the operator sets in `.env`, and from [MCP](cloud-mcp.md), which lets another product such as ChatGPT read Tupa.

## Turn it on

On a server with the [small model at Cloudflare](cloud-ai.md#a-small-model-at-cloudflare) it answers without a key, until the allowance of the day is used. It asks each person first, see [below](#before-the-model-of-the-server-gets-anything). On every other server it is off until a person chooses a model in the settings of any app, and until then no app shows a button for it. Each person on a server makes this choice for themselves, and it always comes before the model of the server.

| Choice    | What it needs                            | Who receives questions and the records they need |
| --------- | ---------------------------------------- | ------------------------------------------------ |
| Anthropic | An API key                               | `api.anthropic.com`                              |
| OpenAI    | An API key                               | `api.openai.com`                                 |
| DeepSeek  | An API key                               | `api.deepseek.com`                               |
| Own model | An address, and a key if it asks for one | That address                                     |

The provider bills the key for each question. A question can lead to several requests, because the model reads records between them.

A custom server key belongs to its configured base URL, including the scheme and path. Enter the key again when moving to another base. If a settings save returns `409 settings_changed`, reload the settings before deciding whether to save again.

The assistant checks the session and saved settings before each new model request in a conversation and before using a tool. Disconnecting stops further steps once the change is detected. It cannot recall data already sent to the provider.

## Which model does what

A person who enters a key does not have to know the models. Tupa sorts the work into three kinds and takes the model that the provider recommends for it.

| Kind    | Work                            | Anthropic         | OpenAI        | DeepSeek        |
| ------- | ------------------------------- | ----------------- | ------------- | --------------- |
| `quick` | Reads a line into a form        | Claude Haiku 5.5  | GPT-6 Luna    | DeepSeek Flash  |
| `daily` | Answers and makes small changes | Claude Sonnet 5.6 | GPT-6.2 Sol   | DeepSeek Flash  |
| `deep`  | Plans something large           | Claude Opus 5.6   | GPT-6.3 Astra | DeepSeek V4 Pro |

Before an answer, the quick model says whether the question is a large one. In the settings a person can choose another model for each kind, or one model for everything. Then no such question is asked. When a key cannot use a model, the next one takes over. An own model does all three until the person chooses others.

The small model of a server does all three as well. It gets the [inputs of the tools in fewer words](../../server/assistant/brief.ts), because it pays for each word again at every step.

The names stand in one file, [models.ts](../../server/assistant/models.ts). Update it when a provider publishes new models. These choices follow the providers' guides and have not been measured with real keys.

**Own model.** Ollama and servers with an OpenAI-compatible `/v1/chat/completions` work. The model must support tools. Only the owner of the server can enter an address, because the server itself opens it. The address must use HTTPS, or be on the same machine as the server, such as `http://127.0.0.1:11434`. A server on Cloudflare cannot reach a model on a home computer unless that computer has a public HTTPS address.

## Before the model of the server gets anything

The owner of a server turns its small model on, but the words belong to the person who writes them. So each person is asked once, before the first question. The page names the company and what it receives. Until they agree the server sends nothing there, whatever the app does, and reads no sentence with it either. The forms then use the rules of the app.

`GET /v1/assistant` shows this. Before a yes, `server` is `null` and `offer` names the model, its host, its company and the page with its terms. `refused` says that the person turned it off, and then no app shows the button. After a yes, `server` has `agreedAt`. An app uses the model only when `agreedAt` is there, because a server from before this question sent words without one.

A yes counts for one person and one company. Another company needs a new one. Taking it back stops an answer at its next step. A person's own key needs no such page, because the page where they enter it names the company. A model on the server's own machine needs none either, because nothing leaves it.

## What is stored

- The key is encrypted with a key derived from the server secret (`TUPA_PEPPER`, or the bootstrap secret). The API never returns it. After that secret changes, enter the key again.
- Conversations are saved on the server until the person deletes them. Other people on the server, app credentials and MCP clients cannot read them.
- Logs contain neither questions, answers nor keys.

## API

These routes need a signed-in session. The SDK has them under `client.assistant`.

| Route                                              | Purpose                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------- |
| `GET /v1/assistant`                                | The current choice, without the key, and the model of the server |
| `PUT /v1/assistant/settings`                       | Check the key or address with the provider, then save it         |
| `PUT /v1/assistant/agreement`                      | Agree to the company at `host`, or take it back                  |
| `DELETE /v1/assistant/settings`                    | Forget the choice and the key                                    |
| `GET /v1/assistant/models`                         | Models that the saved key can use, and the recommended           |
| `GET /v1/assistant/understanding`                  | Who would read a line now, or `null`                             |
| `POST /v1/assistant/understanding`                 | Read a line into an object that a schema describes               |
| `GET /v1/assistant/conversations`                  | The latest 100 conversations                                     |
| `GET` or `DELETE /v1/assistant/conversations/{id}` | One conversation                                                 |
| `POST /v1/assistant/questions`                     | Ask. The answer is a stream of server-sent events                |

An answer starts with `start` and finishes with `end`. Between them come `text`, `tool`, `tool-done` and `change-set`. Closing the connection stops the model, and what it wrote so far is kept. An answer ends after five minutes at the latest. The [schemas](../../packages/typescript/schemas/src/assistant.ts) describe every event.

## Read a line into a form

An app sends the words, what the fields mean and a JSON schema, and gets an object. It never learns which model answered. The person's quick model comes first, then a model that runs on the server's own machine, such as Ollama with `TUPA_AI=local`, then the [small model at Cloudflare](cloud-ai.md#a-small-model-at-cloudflare). A model that the operator pays for elsewhere is never used for this, because the person did not agree to it. Without any model the answer is 409, and `useUnderstanding` from `@tupa/assistant` gives the app nothing to call, so nothing is sent.

Fill in what the app can read by itself first, because a model takes a few seconds. Then check every field of the answer. [understand.ts](../../apps/trip/web/core/understand.ts) in Trip is the example. The words and the answer are neither saved nor logged.

On an iPhone, `Understanding` in [TupaUnderstanding](../../packages/apple/app/Sources/TupaUnderstanding) does the same. There the model of Apple Intelligence comes after the person's own model and before those of the server, and the words then stay on the iPhone. It makes more mistakes than the larger models below, mostly an hour or a day that nobody said. The settings of the app say who reads.

A test with 67 sentences about trips, mostly Chinese and English. The rules and Gemma 4 E2B ran on four CPU cores without a graphics card:

| Reader                               | Everything right | Time  |
| ------------------------------------ | ---------------- | ----- |
| Rules of the app                     | 22               | 1 ms  |
| Rules and Gemma 4 E2B, 2.6 GB        | 60               | 3.5 s |
| Rules and Gemma 4 26B, at Cloudflare | 65               | 2.4 s |
| Rules and Apple's, on an iPhone 17   | 58               | 2.4 s |

Part of the checks around the model were written after seeing its mistakes in these sentences, so expect somewhat less with new ones. Among the models alone, Gemma 4 E2B read 29 of the first 36 sentences right, Qwen 3.5 4B 26, Qwen 3.5 2B 23, Qwen 3 1.7B 19 and Qwen 3.5 0.8B 7.

## Add a tool

Tools are in [server/tools](../../server/tools), and the MCP endpoint uses the same ones. A tool either reads or proposes. None of them writes.

A small local model often misses details. In a test with Qwen 2.5 3B it left out the dates of a new trip. Read the list before you save it, and use a larger model for planning.

## Add it to an app

Put `AssistantProvider` from [@tupa/assistant](../../packages/web/assistant) inside the account provider. `app` is the path of the app, and `onSaved` starts its sync. `AssistantButton` stands left of the avatar and shows nothing until the assistant is set up, `AssistantSection` goes into the settings, and `useOpenRecord` tells it what is on the screen. The [home app](../../apps/home) is the example.
