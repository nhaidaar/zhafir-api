# Zhafir API

A local Cloudflare Worker for the Zhafir learning app. Effect handles routing, validation and OpenAPI. D1 stores curriculum releases and XP receipts. The repository includes its own [sample catalog](content/catalog.json) and has no dependency on the Flutter workspace.

## Run locally

From the repository root with Node.js 24 and npm, run

```sh
npm ci
npm run db:setup
npm run dev
```

Setup applies local migrations and seeds revision 1 if nothing is published. On an upgrade from the three-quiz preview, run setup before editing content. It brings previous receipts into the new ledger. Repeating setup preserves the current publication and progress.

The Worker listens on `127.0.0.1:8787`. The D1 ID is a local placeholder. Keep the demo on localhost and use synthetic profiles. The database under `.wrangler/` stays out of Git.

## Add or edit a lesson

Start from a **complete catalog**. Revision 1 contains 33 reusable levels, 83 questions, and 59 placements across 26 grade maps. The examples follow the app's lesson data. The nine-level grade 4 math objective is a summary of the exercises. These samples need curriculum review before classroom use.

1. Copy [content/catalog.json](content/catalog.json) to `content/draft.json`. For subsequent releases copy the latest published source. Increase `revision` and leave `schemaVersion` at 1.
2. In `levels`, edit an existing entry or copy one with a new unique `id`. Each contains a title, artwork key, lesson and quiz. `b-mtk-1` demonstrates multiple practice steps. `b-bhs-1` demonstrates a timed quiz.
3. In `paths`, add the new ID and its XP cap at the desired position. For example, append `{"id":"b-mtk-3","xp":20}` to the `levels` array on `b-mtk` after creating that level. Reuse the ID on other paths to share material. Progress is scoped to the child, grade, path and level.
4. Check the draft, then publish it locally. Run the commands from the API root.

```sh
npm run content:check -- content/draft.json
npm run content:publish -- content/draft.json
```

Checking a file performs no database writes. Publishing validates it again and writes the full snapshot in one D1 batch. A rejected publication leaves the last release available. Repeating the same release returns `unchanged`. Changed content needs a higher revision. To restore old content, publish a copy with a new revision.

Keep a copy of each published source. Removing a path hides it from the current catalog. A child can finish an older download against its original revision. Keep stable IDs for the same learning activity to retain progress and prevent duplicate XP.

### Content fields

| Field | How to author it |
| --- | --- |
| `subjects` | Use an ID, display name and art key. Array order sets display order. |
| `paths` | Set `subjectId`, grades, phase, element and objective. A covers grades 1–2, B covers 3–4, C covers 5–6. IPAS topics also include a name, description and two artwork keys. |
| `lesson` | Supply `material`, `example`, `artwork` and the first practice question. Use `prompt`, distinct `choices`, zero-based `correctIndex`, `explanation` and optional `hint`. Add ordered steps in `followUps`. |
| `lesson.scene` | Optional built-in activities are `shareOranges`, `village`, `quarters` and `rotation`. For the village scene, keep the road choice first and the house second. |
| `quiz` | Supply `questions`. Optional settings are `count`, `seconds`, `passPercent`, `shuffle`, `shuffleChoices` and `hints`. The default draw uses the whole bank and requires 100% after corrections. |
| Artwork | Reuse the app’s bundled SVG keys. Lesson images use `subjects/`, `objects/` or `levels/`. Quiz images use `subjects/` or `objects/`. Omit the extension. The validator checks key format. The mobile build must contain the files. |

Each question needs a unique ID within its bank, a type, prompt, answers, hint and explanation. See the [schema and checks](src/content.ts).

| Type | Additional fields and submitted input |
| --- | --- |
| `single_choice`, `multiple_choice` | Provide `options`. Send selected labels. Multiple choice ignores order. |
| `true_false`, `image_choice` | Use `Benar` or `Salah`, or supply `images` keyed by option label. Send one label. |
| `matching`, `ordering` | Put `answers` in solution order. For matching, include corresponding `stems`. Send the child's ordered labels. |
| `counting` | Set `items`, `images.item` and the count as a string in `answers`. Send distinct one-based selected item IDs as strings. |
| `fill_blank` | Use `text`, `number`, `decimal`, `bank` or `tiles` for `mode`. Send one value, or one letter per tile in play order. Provide `options` for a word bank. Decimals accept a comma or point. |

## Preview and download

Public subjects and maps show metadata only. The map returns the current revision. A download uses the profile's grade and requires the preceding level to be complete. It includes practice and quiz answers for offline feedback, so store the package only with that profile. Omit the revision to fetch the latest package.

```sh
curl -fsS http://127.0.0.1:8787/health
curl -fsS 'http://127.0.0.1:8787/subjects?grade=3'
curl -fsS 'http://127.0.0.1:8787/paths/b-mtk?grade=3'
curl -fsS 'http://127.0.0.1:8787/paths/b-mtk/levels/b-mtk-1?revision=1' \
  -H 'Authorization: Bearer local-3-a'
curl -fsS http://127.0.0.1:8787/openapi.json
```

`npm run dev` enables one sample token per grade, `local-1-a` through `local-6-a`. Use `local-3-b` to try a sibling. Without the `LOCAL_DEMO=1` binding, downloads and submissions return 401. Replace these fixtures with family authentication before hosting.

## Sync a completed quiz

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

The Worker regrades the exact revision. Send the draw in play order, followed by corrections for missed questions in the same order until the threshold is reached. Each submission accepts up to 100 answer entries including corrections. D1 stores the receipt and request digest. Raw answers stay on the device.

- Retry a failed sync with the same attempt ID and body. Apply each receipt once. Retries return the historical best from that receipt.
- Replay with a new attempt ID. `earnedXp` is the gain over the previous best across revisions. `levelXp` is the best when the receipt was issued.
- Timed submissions require nondecreasing `elapsedMs` for each answer. Only correct first answers strictly before the deadline earn XP. Two of three timely answers earn 23 of 35 XP. A perfect replay adds 12. The device reports elapsed time and the offline draw. The Worker cannot independently verify either.

Invalid requests return 400, unknown profiles 401, and missing placements or revisions 404. On 409 `LevelLocked`, sync the previous level first. On 409 `AttemptIdReused`, preserve the original submission. Invalid or incomplete rounds return 422. Retry storage failures (503) with the same attempt ID.

## Verify

`npm run check` generates Worker types, type-checks, tests the CLI and HTTP behavior against isolated local D1, and builds a minified dry run. `npm test` runs both test suites. See [the glossary](CONTEXT.md) for learning and reward terms.

This repository supplies the local backend. Flutter still reads its bundled data. Mobile integration will need to save the download revision, active time per answer and a stable attempt ID for retries.
