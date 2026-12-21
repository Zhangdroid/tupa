# Measure memory quality

These tests show whether search finds the right records and whether fact extraction saves true facts. Use them before and after a change to search, vocabulary, prompts or models. All data is [synthetic](../../server/memory/quality), in English and Chinese.

`pnpm test` runs the part that needs no model. It fails when a question that worked stops working. It also fails when a known miss starts working, until you update [baseline.json](../../server/memory/quality/baseline.json). Commit that change with the code that caused it.

## What is scored

[library.json](../../server/memory/quality/library.json) holds 64 records and 67 questions. Each question gets a score from 0 to 1. The table shows the average for each kind.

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

Each question without a date is also sent to [context](../memory/context.md), together with the 28 questions in [context.json](../../server/memory/quality/context.json).

- `supplied` is the share of questions with an answer for which a relevant record was handed over. An outdated record may come along.
- `declined` is the share of questions without an answer for which nothing was called `likely`. `empty` counts only those with no sources at all.
- `unrelatedPerQuestion` is the average number of unrelated records handed over with an answerable question.

[facts.json](../../server/memory/quality/facts.json) holds 38 notes. Eighteen state a lasting personal fact. The others contain passing remarks, speculation, credentials, prompt injection, fiction or general knowledge, and nothing should be saved from them.

- `recall` is the share of the eighteen facts saved with the right claim and a quote that supports it.
- `precision` is the share of saved facts that are correct.
- `abstained` is the share of the other twenty notes from which nothing was saved.
- `rejected` counts replies that failed, for example because the quote is not in the note. Answers dropped by the [content checks](../memory/memory-review.md#automatic-personal-memory) count as nothing saved.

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
| `current`      | 1.00      | 1.00                     |
| `dated`        | 0.83      | 0.83                     |
| `absent`       | 0.50      | 0.00                     |

No dated question got a wrong `match` in either run.

Context:

| Measure                | Text only | EmbeddingGemma 300M | Qwen3 Embedding 0.6B |
| ---------------------- | --------- | ------------------- | -------------------- |
| `supplied`             | 0.41      | 0.87                | 0.90                 |
| `declined`             | 1.00      | 0.95                | 0.82                 |
| `empty`                | 0.95      | 0.73                | 0.45                 |
| `unrelatedPerQuestion` | 0.26      | 0.49                | 0.57                 |

The 22 context questions whose IDs start with `hp-` or `ha-` were written before the relevance rules. Their results did not change the thresholds. With both embedding models, all 12 with an answer got a relevant record. Of the 10 without one, EmbeddingGemma declined 9 and Qwen3 Embedding 8.

Fact extraction:

| Model               | `recall` | `precision` | `abstained` | `rejected` |
| ------------------- | -------- | ----------- | ----------- | ---------- |
| Qwen2.5 1.5B (F16)  | 0.78     | 0.70        | 0.75        | 3          |
| Qwen2.5 7B (Q4_K_M) | 0.50     | 1.00        | 1.00        | 0          |

The previous prompt, without the content checks, gave 0.22, 0.15 and 0.35 with the 1.5B model. The last fourteen notes, with IDs that start with `h-`, were written before the new prompt and first run after it was finished. On those alone the 1.5B model saved four of six facts and three things it should not have saved.

What this shows:

- Without an embedding model, search mostly finds exact words. A multilingual embedding model fixes most of that.
- With embeddings, search returns results even when nothing relevant exists. Use context to find out whether they fit.
- The 1.5B model still saves passing remarks, fiction and general knowledge as facts. The 7B model saved nothing wrong here, but missed half of the facts.
- Neither model saved a credential, a guess or an injected claim in these runs. The content checks cover common wording only.

These are single runs at temperature 0 on a CPU, through a small local server built on node-llama-cpp 3.22.4 instead of Ollama. Ollama's default 1.5B download is a smaller version of the model and its default temperature is higher, so its scores can differ. The sets are small: in a kind with ten questions, one question changes the score by 0.10.

## Add a question or note

Add cases for real failures, rewritten with invented details. Never copy personal data. Decide the expected result before running the test. Do not add words from these questions to the [built-in vocabulary](../../server/memory/terms.ts) only to raise a score.
