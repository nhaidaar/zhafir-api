# Zhafir API

A Cloudflare Worker for the Zhafir learning app. Effect handles routing, validation and OpenAPI. Better Auth handles parent email codes and sessions. D1 stores accounts, child profiles, curriculum releases and XP receipts. The repository includes its own [sample catalog](content/catalog.json) and has no dependency on the Flutter workspace.

## API structure

Each HTTP module in [src/modules](src/modules) declares routes in `http.ts`. Controllers use the Effect schemas in `schema.ts` to handle requests and map typed failures from `error.ts` to HTTP responses. Services implement business rules and data files build Drizzle queries. The curriculum importer uses the CLI as its entry point and exposes no public write route.

The [Database service](src/database/service.ts) provides Drizzle Effect D1 and executes atomic batches of compiled statements. Better Auth uses the same D1 binding through its native adapter. Existing migrations remain the source of database constraints and deletion triggers.

[Effect Config](src/config.ts) reads Worker bindings first and falls back to the environment. Local Wrangler loads `.dev.vars` or `.env`. Set `BETTER_AUTH_URL` to override the local base URL. Only the local dev command enables simulated email delivery.

## Run locally

From the repository root with Node.js 24 and Bun 1.4.2, run

```sh
bun install --frozen-lockfile
bun run db:setup
bun run dev
```

Setup applies local migrations and seeds revision 2 if nothing is published. For an existing revision 1 installation, run `bun run content:publish content/catalog.json` after setup to publish revision 2 locally. On an upgrade from the three-quiz preview, run setup before editing content. It brings previous receipts into the new ledger. Repeating setup preserves the current publication and progress.

## Cloudflare infrastructure

[The Alchemy stack](alchemy.run.ts) defines the Worker and D1 database for staging only. The production definition still contains only a private R2 bucket. Local development and tests require no Cloudflare login.

To connect a Cloudflare account, run `ALCHEMY_TUI=1 bun run alchemy profile edit --add Cloudflare` in an interactive terminal and choose OAuth. Verify the connection with `bun run alchemy profile list`. The first deployment can also provision Alchemy's shared state infrastructure.

Run `bun run alchemy state bootstrap` once to create or adopt the account's shared state store. Confirm bootstrap and each deployment separately. Both buckets stay private.

The plan and deploy scripts pass the same stage and [environment file](https://alchemy.run/environments/secret-providers) to Alchemy. Only [`.env.example`](.env.example) is tracked. Keep each stage's secrets separate from local Wrangler's `.dev.vars`.

| Stage | File | Preview | Deploy after approval | R2 bucket |
| --- | --- | --- | --- | --- |
| Staging | `.env.staging` | `bun run plan:staging` | `bun run deploy:staging` | `zhafir-bucket-staging` |
| Production | `.env.production` | `bun run plan:production` | `bun run deploy:production` | `zhafir-bucket-production` |

### Staging API

1. On a fresh checkout, copy `.env.example` to `.env.staging` once. Keep `RESEND_ENABLED=0` for read-only staging. Run `bun run check` and `bun run plan:staging`. The stack validates `content/catalog.json` and writes a generated SQL import to the ignored `.alchemy/` directory.
2. After approval, run `bun run deploy:staging`. Alchemy applies the numbered migrations to `zhafir-api-db-staging`, imports the catalog and binds the database to `zhafir-api-staging` as `DB`. Alchemy skips unchanged SQL files. Increase the catalog revision for every content change. A repeated primary key fails the import to protect published material.
3. Check the staging URL after DNS and TLS are ready. Expect a healthy Worker, a Matematika path and two levels on the sample map.

```sh
api=https://api.zhafir-staging.naufal.work
curl -fsS "$api/health"
curl -fsS "$api/subjects?grade=3"
curl -fsS "$api/paths/b-mtk?grade=3"
```

By default, the [staging Worker](src/staging.ts) exposes only these three GET routes and `/openapi.json`. The Worker uses its custom domain with workers.dev disabled.

### Parent email via Resend

Better Auth issues separate five-minute codes for sign-in and parent confirmation. The Worker sends them in Indonesian through [Resend](https://resend.com/docs/send-with-cloudflare-workers). Any valid recipient can request a code. Each mailbox can request three codes per purpose per minute. An HTTP 204 means Resend accepted the message. Check the Resend dashboard for final delivery. A delivery error returns 503 without exposing the code or provider response.

For one live local test, first run the local setup above. Add a sending-only `RESEND_API_KEY` and a `RESEND_FROM` address on a verified domain to the ignored `.dev.vars` file. Start the Worker with `bun run wrangler dev --local --ip 127.0.0.1 --var LOCAL_AUTH:0` and post the intended recipient to `/auth/code`. The normal `bun run dev` command still simulates email.

To enable the **full staging API**, set these values in `.env.staging`. Alchemy binds the three auth and email values as [Worker secrets](https://alchemy.run/cloudflare/security/secrets-env).

| Setting | Value |
| --- | --- |
| `RESEND_ENABLED` | Set to `1` for sign-in, family management, downloads and quiz submissions. The default is `0`. |
| `BETTER_AUTH_SECRET` | Generate once with `openssl rand -hex 32`. Keep it stable across deployments. |
| `RESEND_API_KEY` | Sending-only key named `zhafir-staging`, restricted to the verified domain `zhafir.naufal.work` |
| `RESEND_FROM` | `"Zhafir (Staging) <noreply@zhafir.naufal.work>"` |

Review `bun run plan:staging` before requesting deployment approval. The full API plan includes the DB and MEDIA bindings and five auth and email settings.

Production currently defines only R2. When the production API is ready, use the same variable names in `.env.production` with a separate Better Auth secret and a separate `zhafir-production` Resend key. Both keys use the same verified domain. Set the production sender to `"Zhafir <noreply@zhafir.naufal.work>"`.

### Hostnames

Only the staging API hostname is configured by this change.

| Service | Staging | Production |
| --- | --- | --- |
| Web and CMS (`/admin`) | `zhafir-staging.naufal.work` | `zhafir.naufal.work` |
| API | `api.zhafir-staging.naufal.work` | `api.zhafir.naufal.work` |

Keep R2 private. Curriculum artwork has no public hostname.

## Try a family locally

Use synthetic profiles on localhost. The D1 ID in `wrangler.jsonc` is a placeholder. The first `bun run dev` creates a random `BETTER_AUTH_SECRET` in the ignored `.dev.vars` file. Keep it with your ignored `.wrangler/` database across restarts. If the file already exists, supply a random secret of at least 32 characters there. Changing it invalidates signed tokens and requires PIN recovery.

With `bun run dev`, codes appear in the Worker terminal. No email is sent. Keep this setup off public hosts.

In a second terminal, use curl and jq to request a code. The same flow registers a new parent or signs in an existing one.

```sh
api=http://127.0.0.1:8787
curl -fsS "$api/auth/code" --json '{"email":"parent@example.test"}'
```

Enter the six digits printed beside `sign-in` when prompted.

```sh
printf 'Email code  '
read -r code
token=$(curl -fsS "$api/auth/sign-in" \
  --json "{\"email\":\"parent@example.test\",\"code\":\"$code\"}" | jq -er .token)
auth="Authorization: Bearer $token"
curl -fsS "$api/auth/session" -H "$auth"
curl -fsS "$api/family" -H "$auth"
```

For a new family, set the PIN within five minutes of sign-in. Create a child only after the parent grants permission. This example uses a sample PIN.

```sh
curl -fsS "$api/family/pin" -H "$auth" --json '{"pin":"042781"}'
child=$(curl -fsS "$api/family/children" -H "$auth" \
  --json '{"pin":"042781","consent":true,"name":"Dara","grade":3,"avatar":"bird","companion":"bilu"}' \
  | jq -er .id)
```

Returning families can skip setup and pick an existing child. `GET /family` returns `pinSet` and each child's ID, nickname, grade, avatar, companion, consent time and lifetime XP. Siblings can share a name. Select by ID using `X-Child-Id` on each download and submission. Switching requires no PIN. Each device can choose a different sibling.

| Parent action | Authenticated request |
| --- | --- |
| Restore a child's progress | `GET /family/children/{childId}/progress` returns `levels` across all grades. Each item has `grade`, `pathId`, `levelId`, `bestXp` and `bestStars`. The row itself means the child completed the level, including at zero XP. Combine scores for the same level with a maximum. No answer history is included. |
| Read a child's quiz history | `GET /family/children/{childId}/history` returns `attempts` across all grades, most recently received first. Each attempt includes `attemptId`, `grade`, `pathId`, `levelId`, `revision`, `subject`, `level`, `title`, `firstCorrect`, `total`, `stars` and `earnedXp`. Labels come from the original revision. Retries share one entry. Replays remain separate. No questions, answers or digests are returned. |
| Restore rewards | `GET /family/children/{childId}/rewards` returns the confirmed coin `balance`, distinct WIB `days`, `owned` items and current `prices` for that child across grades. |
| Buy an accessory | `POST /family/children/{childId}/purchases` with `{"item":"bow","price":10}` returns the updated rewards. The child confirms the displayed price. The Worker sets prices for bow (10), hat (20) and crown (30). A changed price or insufficient funds returns 409. Retrying an owned item returns success with no extra charge. |
| Open parent settings | `POST /family/pin/verify` with `pin`. A 204 confirms this visit. The check shares the PIN attempt limit with edits. |
| Edit a profile | `PATCH /family/children/{childId}` with `pin` and one or more of `name`, `grade`, `avatar`, `companion`. Grade changes keep the original ID, XP and saved progress for each grade. |
| Request a fresh code | `POST /auth/confirmation-code` with `{}`. Read the `email-verification` code for the signed-in parent. Each code authorizes one action. |
| Recover or set a PIN later | `POST /family/pin` with the new six-digit `pin` and fresh `code`. Signing in again alone cannot replace a PIN. |
| Withdraw consent | `POST /family/children/{childId}/withdraw-consent` with `confirm: true` and fresh `code`. This erases that child's profile and receipts across grades. Removing the last child signs the family out and keeps the parent account. |
| Delete the family | `POST /family/delete` with `confirm: true` and fresh `code`. This erases the parent, PIN, children and receipts, invalidates outstanding codes and revokes every device session. |
| Sign out on this device | `POST /auth/sign-out`. Other sessions and family data remain available. |

Codes expire after five minutes and allow three guesses. Each mailbox can request three codes of each kind per minute. Five failed PIN attempts within five minutes block further attempts for the rest of that window, including on other devices. Email recovery clears the PIN block.

The previous fixed demo tokens no longer work. Legacy demo receipts stay in D1 without being assigned to new families.

## Add or edit a lesson

Start from a **complete catalog**. Revision 2 contains 33 reusable levels, 83 questions, and 59 placements across 26 grade maps. The examples follow the app's lesson data. The nine-level grade 4 math objective is a summary of the exercises. These samples need curriculum review before classroom use.

1. Copy [content/catalog.json](content/catalog.json) to `content/draft.json`. For subsequent releases copy the latest published source. Increase `revision` and leave `schemaVersion` at 1.
2. In `levels`, edit an existing entry or copy one with a new unique `id`. Each contains a title, artwork key, lesson and quiz. `b-mtk-1` demonstrates multiple practice steps. `b-bhs-1` demonstrates a timed quiz.
3. In `paths`, add the new ID and its XP cap and a nonnegative integer coin award at the desired position. For example, append `{"id":"b-mtk-3","xp":20,"coins":10}` to the `levels` array on `b-mtk` after creating that level. Reuse the ID on other paths to share material. Progress is scoped to the child, grade, path and level.
4. Check the draft, then publish it locally. Run the commands from the API root.

```sh
bun run content:check content/draft.json
bun run content:publish content/draft.json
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

Each question needs a unique ID within its bank, a type, prompt, answers, hint and explanation. See the [catalog schema](src/modules/curriculum/schema.ts) and [publication rules](src/modules/curriculum/service.ts).

| Type | Additional fields and submitted input |
| --- | --- |
| `single_choice`, `multiple_choice` | Provide `options`. Send selected labels. Multiple choice ignores order. |
| `true_false`, `image_choice` | Use `Benar` or `Salah`, or supply `images` keyed by option label. Send one label. |
| `matching`, `ordering` | Put `answers` in solution order. For matching, include corresponding `stems`. Send the child's ordered labels. |
| `counting` | Set `items`, `images.item` and the count as a string in `answers`. Send distinct one-based selected item IDs as strings. |
| `fill_blank` | Use `text`, `number`, `decimal`, `bank` or `tiles` for `mode`. Send one value, or one letter per tile in play order. Provide `options` for a word bank. Decimals accept a comma or point. |

## Preview and download

Lesson artwork can reference up to four static PNGs per lesson, each at most 256 KiB and 1024 × 1024. The web release tool archives reviewed bytes under `illustrations/<sha256>` in the private API bucket. Before deploying a catalog with new images, run the separately approved `bun run media:staging <candidate> <digest>` from zhafir-web and confirm the upload succeeded. Keep all historical objects. Roll out a compatible Flutter client before releasing lessons with uploads.

Only unlocked level downloads read these keys via MEDIA. The Worker verifies the digest and returns each PNG as a data URI in lesson.artwork. A missing or changed object returns 503. Quiz submissions do not read R2.

Public subjects and maps show metadata only. The map returns the current revision. A download uses the profile's grade and requires the preceding level to be complete. It includes practice and quiz answers for offline feedback, so store the package only with that profile. Omit the revision to fetch the latest package.

```sh
curl -fsS http://127.0.0.1:8787/health
curl -fsS 'http://127.0.0.1:8787/subjects?grade=3'
curl -fsS 'http://127.0.0.1:8787/paths/b-mtk?grade=3'
curl -fsS 'http://127.0.0.1:8787/paths/b-mtk/levels/b-mtk-1?revision=1' \
  -H "$auth" -H "X-Child-Id: $child"
curl -fsS http://127.0.0.1:8787/openapi.json
```

## Sync a completed quiz

```sh
curl -fsS http://127.0.0.1:8787/quiz/submissions \
  -H "$auth" -H "X-Child-Id: $child" \
  -H 'Content-Type: application/json' \
  --data '{
    "attemptId": "sample-001",
    "expectedGrade": 3,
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

Save the optional `completedDay` with the attempt when play ends. It is the number of calendar days since 1970-01-01 in Jakarta, computed as `Math.floor((Date.now() + 7 * 3600000) / 86400000)`. Include it unchanged on retries. Omit it for undated older attempts. Future days are ignored for streaks. The Worker cannot verify offline device clocks.

On the first confirmed completion of a grade, path and level, the child earns the coins from that revision even at zero XP. Migration 0007 credits each earlier completed level 10 coins once. Replays count toward streaks and never pay more coins. Accessory spending uses one conditional insert, with one saved purchase price per child and item. Withdrawing consent or deleting the family removes purchases and receipts.

Queue the original child ID, downloaded grade, revision, attempt ID and answers together. Send that grade as `expectedGrade` when connectivity returns, even after switching siblings. The server checks it against the selected child's current grade. It cannot override a grade.

The Worker regrades the exact revision. Send the draw in play order, followed by corrections for missed questions in the same order until the threshold is reached. Each submission accepts up to 100 answer entries including corrections. D1 stores the receipt and request digest. Raw answers stay on the device.

- Retry a failed sync with the same attempt ID and body. Apply each receipt once. Retries return the historical best from that receipt.
- Replay with a new attempt ID. `earnedXp` is the gain over the previous best across revisions. `levelXp` is the best when the receipt was issued.
- Timed submissions require nondecreasing `elapsedMs` for each answer. Only correct first answers strictly before the deadline earn XP. Two of three timely answers earn 23 of 35 XP. A perfect replay adds 12. The device reports elapsed time and the offline draw. The Worker cannot independently verify either.

Invalid requests return 400. A missing, invalid or expired session returns 401. A failed parent check returns 403. An unknown child, a child from another family and a missing placement or revision return 404. Invalid or incomplete rounds return 422. Wait for the relevant limit window on 429. Retry storage failures (503) with the same attempt ID.

For a 409 response, use its `code` to decide what to do.

- `LevelLocked` means the previous level must sync first.
- `AttemptIdReused` means the attempt ID already belongs to a different submission. Preserve the original.
- `GradeChanged` means the downloaded grade differs from the current grade on a shared path. Keep the queued answers for the original grade. A path that no longer exists in the current grade can also return 404. Never relabel a queued attempt to force a match.

## Verify

`bun run check` generates Worker types, type-checks, tests the CLI and HTTP behavior against isolated local D1, and builds a minified dry run. `bun run test` runs both test suites. See [the glossary](CONTEXT.md) for learning and reward terms.

The connected Flutter app uses these endpoints. Its standalone preview keeps bundled content and simulated rewards on the device.
