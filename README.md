# Zhafir API

A local Cloudflare Worker for the Zhafir learning app. Effect provides HTTP routing, validation and OpenAPI. D1 holds the catalog, quiz keys and XP receipts. This directory is a standalone Git repository. It can move with its hidden `.git` directory to any location.

## Run locally

Use Node.js 24 and npm. From this repository root, run

```sh
npm ci
npm run db:setup
npm run dev
```

The Worker listens on `http://127.0.0.1:8787`. The default configuration uses a placeholder D1 ID. Migration and seed commands target local storage under `.wrangler/`. Repeating setup preserves attempts. Keep the demo on localhost and use synthetic data only.

```sh
curl -fsS http://127.0.0.1:8787/health
curl -fsS 'http://127.0.0.1:8787/subjects?grade=3'
curl -fsS http://127.0.0.1:8787/openapi.json
```

Health checks Worker liveness. The subjects endpoint reads D1 for one grade from 1 through 6. Its sample catalog has 59 level placements across 26 paths. Grades 3–6 include Alam and Sejarah as separate paths within IPAS.

## Try a quiz

`npm run dev` enables three local bearer tokens. `local-3-a` and `local-3-b` represent separate children in grade 3. `local-4-a` represents a child in grade 4. Without the `LOCAL_DEMO=1` binding, quiz submissions return 401. Replace this fixture with family authentication before hosting.

```sh
curl -fsS http://127.0.0.1:8787/quiz/submissions \
  -H 'Authorization: Bearer local-3-a' \
  -H 'Content-Type: application/json' \
  --data '{
    "attemptId": "sample-001",
    "pathId": "b-mtk",
    "levelId": "b-mtk-1",
    "revision": 1,
    "answers": [
      {"questionId": "four", "input": ["8 jeruk"]},
      {"questionId": "equal", "input": ["3 × 2", "2 + 2 + 2"]},
      {"questionId": "five", "input": ["10"]}
    ]
  }'
```

The first completion on a fresh profile returns

```json
{"attemptId":"sample-001","firstCorrect":3,"total":3,"stars":3,"earnedXp":35,"levelXp":35}
```

Three quiz banks support submissions at revision 1. The other placements are catalog examples.

| Level | Grade 3 path | Grade 4 path | Level ID | Questions | XP cap |
| --- | --- | --- | --- | --- | --- |
| Kebun jeruk | b-mtk | 4-mtk | b-mtk-1 | Any 3 of 4 | 35 |
| Berbagi rata | b-mtk | 4-mtk | b-mtk-2 | Both, after Kebun jeruk | 15 |
| Sepeda Raka | b-bhs | b-bhs | b-bhs-1 | All 3, 90 seconds | 35 |

Send a completed attempt in play order, followed by corrections for missed questions in the same order. Each sample requires all questions to be correct eventually. D1 stores the score and a request digest. Raw answer history stays on the device.

- **Retry** the same body and attempt ID after a network failure. The Worker returns the original receipt, even after a later improvement. Apply each receipt once per profile and attempt ID.
- **Replay** with a new attempt ID. `earnedXp` is the increase over the child's previous best. `levelXp` is the best at the time of that receipt. An old retry can return a lower historical best.
- **Timed answers** include nondecreasing `elapsedMs` values measured in active play time. Correct first answers before 90,000 ms count. Later answers still complete the level. Two of three timely answers earn 23 XP. A perfect replay adds 12. Offline timing is reported by the client and cannot be independently verified here.

The Worker rejects malformed or extra fields (400), unknown profiles (401), unknown placements or revisions (404), locked levels or conflicting attempt IDs (409), and invalid or incomplete answer sequences (422). For `LevelLocked`, sync the preceding level first. For `AttemptIdReused`, preserve the original attempt. Retry storage failures (503) with the same ID.

## Verify

Run `npm run check` to generate local Worker types, type-check, test through HTTP in the Workers runtime with isolated D1, and build a minified dry run. `npm test` runs the HTTP suite alone. Neither command needs a Cloudflare account. See [the glossary](CONTEXT.md) for progression and reward rules.
