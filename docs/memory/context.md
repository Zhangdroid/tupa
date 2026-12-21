# Give an assistant the right context

Before an assistant answers a question about the user, it should read the records that matter, name them as sources, and say when there are none. `POST /v1/memory/context` does the first part in one call. [Search](search.md) always ranks something. Context also decides whether the results have anything to do with the question.

## Ask for context

```ts
const context = await client.memoryContext({
  q: 'Where did I park at the airport?',
  timeZone: 'America/Los_Angeles',
});
```

`q` is the question. `type`, `day`, `timeZone` and `limit` (1–10, default 5) are optional. The search covers the current zone.

| `state`     | Meaning                                                            | What the assistant should do                           |
| ----------- | ------------------------------------------------------------------ | ------------------------------------------------------ |
| `found`     | At least one source is likely about the question                   | Answer from the sources and cite them                  |
| `uncertain` | The sources may be unrelated                                       | Use them only if they answer the question              |
| `none`      | Nothing fits                                                       | Say that the library has nothing about it              |
| `indexing`  | Nothing fits yet, and some records are still waiting for the index | Say that the answer may be missing, or ask again later |

Each source has a number, the record's ID and revision, its title, date and event time, and up to four passages with anchors. `relevance` is `likely` or `possible`. For a question about a day, `answer` works as in [search](search.md).

`text` contains the same sources with short instructions, ready to place in a system prompt:

```ts
const { output } = await client.invoke({
  version: 1,
  model: 'default',
  task: 'chat',
  input: { system: context.text, messages: [{ role: 'user', content: question }], maxTokens: 512 },
});
```

Tupa does not send context to a model by itself. If the model is remote, show the user what will be sent and follow the [approval step](cloud-ai.md#discover-and-invoke). Keep `sources` to show the user where an answer came from.

## Assistants connected through MCP

`get_context` is available with personal tokens and with app credentials that have `allowMemory`. The server tells connected assistants to call it before they answer questions about the user. Whether they do is up to the assistant. An assistant sees only the types and fields the owner approved. If it can read only some fields of a record, the source has no date, and other fields never affect the result. Calls appear in the [access history](../access/access-audit.md) as `search_memory`.

## How relevance is decided

A source is `likely` when it contains at least 60% of the words that matter in the question, or when its meaning is much closer to the question than unrelated text is. To measure that, the server embeds 32 fixed, neutral sentences once per start with the configured [embedding model](search.md) and compares the question with them. They contain no user data. With a remote embedding model this adds 32 short requests.

Limits to know about:

- Without an embedding model, only shared words count. Questions that use other words than the record usually get `none`.
- A source can be about the right person or thing and still not contain the answer. `found` does not mean answered.
- Record text can contain instructions written by others. Each source is one line of JSON, so it cannot pose as another source, but a model can still be misled. Never let an answer trigger an action without review.

The scores for real models are in [Measure memory quality](../testing/memory-quality.md).
