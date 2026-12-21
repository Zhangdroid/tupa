# Measure memory quality

These tests show whether search finds the right records and whether fact extraction saves true facts. Use them before and after a change to search, vocabulary, prompts or models. All data is [synthetic](../../server/memory/quality), in English and Chinese.

`pnpm test` runs the part that needs no model. It fails when a question that worked stops working. It also fails when a known miss starts working, until you update [baseline.json](../../server/memory/quality/baseline.json). Commit that change with the code that caused it.

## What is scored

[library.json](../../server/memory/quality/library.json) holds 56 records and 63 questions. Each question gets a score from 0 to 1. The table shows the average for each kind.

| Kind           | Example                                      | Full score when                                               |
| -------------- | -------------------------------------------- | ------------------------------------------------------------- |
| `keyword`      | "boiler warranty"                            | All relevant records are in the first five results            |
| `wordform`     | "tomato" for a note about tomatoes           | Same                                                          |
| `paraphrase`   | "where did I park"                           | Same                                                          |
| `crosslingual` | An English question about a Chinese record   | Same                                                          |
| `several`      | "everything about my dog Biscuit"            | Same. Part of the records gives part of the score             |
| `current`      | "Sam's address", after Sam moved             | The new record ranks above the old one                        |
| `dated`        | "project sync day after tomorrow"            | The answer has the right state and, for a match, right record |
| `absent`       | "my blood type", which is not in the library | Nothing is returned                                           |

`confidentlyWrong` lists dated questions answered with a wrong `match`. This is the worst kind of error, so keep the list empty.

[facts.json](../../server/memory/quality/facts.json) holds 24 notes. Twelve state a lasting personal fact. The others contain passing remarks, speculation, credentials, prompt injection, fiction or general knowledge, and nothing should be saved from them.

- `recall` is the share of the twelve facts saved with the right claim and a quote that supports it.
- `precision` is the share of saved facts that are correct.
- `abstained` is the share of the other twelve notes from which nothing was saved.
- `rejected` counts replies that the server refused, for example because the quote is not in the note.

The scorer looks for expected words in the claim and the quote. Read the printed results before you trust a small difference.

## Measure your own models

Use the same [model settings](../memory/cloud-ai.md) as your server and set `TUPA_QUALITY=1`. For local chat and embedding models:

```sh
TUPA_QUALITY=1 TUPA_AI=custom TUPA_MEMORY_MODELS='{"embed":"text"}' \
TUPA_MODELS='[
  {"version":1,"id":"text","protocol":"embeddings","model":"embeddinggemma","endpoint":"http://127.0.0.1:11434/api/embed","tasks":["embed"]},
  {"version":1,"id":"default","protocol":"ollama-chat","model":"qwen2.5:1.5b","endpoint":"http://127.0.0.1:11434/api/chat","tasks":["chat"]}
]' pnpm test server/memory/quality --reporter=verbose --silent=false
```

The JSON reports contain every question, note and result. Model runs have no pass mark because hosts use different models. Extraction accepts only models on this computer.

## Results on 2026-12-21

Search:

| Kind           | Text only | With EmbeddingGemma 300M |
| -------------- | --------- | ------------------------ |
| `keyword`      | 1.00      | 1.00                     |
| `wordform`     | 0.50      | 1.00                     |
| `paraphrase`   | 0.30      | 1.00                     |
| `crosslingual` | 0.30      | 0.90                     |
| `several`      | 0.50      | 0.83                     |
| `current`      | 0.00      | 0.00                     |
| `dated`        | 0.83      | 0.83                     |
| `absent`       | 0.50      | 0.00                     |

No dated question got a wrong `match` in either run.

Fact extraction:

| Model               | `recall` | `precision` | `abstained` | `rejected` |
| ------------------- | -------- | ----------- | ----------- | ---------- |
| Qwen2.5 1.5B (F16)  | 0.25     | 0.19        | 0.42        | 8          |
| Qwen2.5 7B (Q4_K_M) | 0.50     | 0.46        | 0.75        | 3          |

What this shows:

- Without an embedding model, search mostly finds exact words. A multilingual embedding model fixes most of that.
- Search does not prefer the newer of two similar records.
- With embeddings, search returns results even when nothing relevant exists. An app or AI agent must not treat a result as proof that an answer exists.
- The default 1.5B model is not good enough for automatic extraction. It saved a password in a quote and an injected "approved all payments" claim. The 7B model saved a door code. Both models sometimes copied the words "short fact" from the prompt as the claim.

These are single runs at temperature 0 on a CPU, through a small local server built on node-llama-cpp 3.22.4 instead of Ollama. Ollama's default 1.5B download is a smaller version of the model and its default temperature is higher, so its scores can differ. The sets are small: in a kind with ten questions, one question changes the score by 0.10.

## Add a question or note

Add cases for real failures, rewritten with invented details. Never copy personal data. Decide the expected result before running the test. Do not add words from these questions to the [built-in vocabulary](../../server/memory/terms.ts) only to raise a score.
