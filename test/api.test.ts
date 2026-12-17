import { applyD1Migrations, reset } from "cloudflare:test"
import { env, exports } from "cloudflare:workers"
import { expect, inject, it } from "vitest"
import { gradeFor, learnerHeaders, pin, request, signIn, type Learner } from "./fixtures"

const get = (path: string) => exports.default.fetch("https://zhafir.test" + path)

it("answers the Worker health probe", async () => {
  const response = await get("/health")
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: "ok" })
})

it("lists grade 3 paths with both topics under IPAS", async () => {
  const response = await get("/subjects?grade=3")
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    grade: 3,
    subjects: [
      {
        id: "mtk",
        name: "Matematika",
        art: "sempoa",
        paths: [{ id: "b-mtk", topic: null, levelCount: 2 }],
      },
      {
        id: "bhs",
        name: "Bahasa Indonesia",
        art: "cerita",
        paths: [{ id: "b-bhs", topic: null, levelCount: 2 }],
      },
      {
        id: "pkn",
        name: "Pancasila",
        art: "merah-putih",
        paths: [{ id: "b-pkn", topic: null, levelCount: 2 }],
      },
      {
        id: "ipas",
        name: "IPAS",
        art: "globe",
        paths: [
          { id: "b-alam", topic: "Alam", levelCount: 2 },
          { id: "b-sjr", topic: "Sejarah", levelCount: 2 },
        ],
      },
    ],
  })
})

it.each([
  [1, "a-mtk", 2, 3],
  [2, "a-mtk", 2, 3],
  [3, "b-mtk", 2, 4],
  [4, "4-mtk", 9, 4],
  [5, "c-mtk", 2, 4],
  [6, "c-mtk", 2, 4],
])(
  "selects the right subjects and math route for grade %i",
  async (grade, id, levelCount, size) => {
    const response = await get("/subjects?grade=" + grade)
    const catalog = await response.json<{ subjects: unknown[] }>()
    expect(catalog.subjects).toHaveLength(size)
    expect(catalog.subjects[0]).toMatchObject({ name: "Matematika", paths: [{ id, levelCount }] })
  },
)

it.each([
  "",
  "?grade=0",
  "?grade=7",
  "?grade=3.5",
  "?grade=abc",
  "?grade=3e0",
  "?grade=03",
  "?grade=2&grade=4",
])("rejects missing or ambiguous grades %s", async (query) => {
  const response = await get("/subjects" + query)
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ status: 400 })
})

it("publishes the HTTP contract without private quiz keys", async () => {
  const response = await get("/openapi.json")
  expect(response.status).toBe(200)
  const spec = await response.json()
  expect(spec).toMatchObject({
    info: { title: "Zhafir", version: "0.1.0" },
    paths: {
      "/health": { get: { responses: { "200": {} } } },
      "/subjects": {
        get: {
          parameters: [
            { name: "grade", required: true, schema: { enum: ["1", "2", "3", "4", "5", "6"] } },
          ],
          responses: { "200": {}, "400": {}, "503": {} },
        },
      },
      "/quiz/submissions": {
        post: {
          description: expect.stringContaining("attemptId"),
          security: [{ bearer: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  properties: {
                    attemptId: { pattern: expect.any(String) },
                    answers: { minItems: 1, maxItems: 100 },
                  },
                  additionalProperties: false,
                },
              },
            },
          },
          responses: {
            "200": {},
            "400": {},
            "401": {},
            "404": {},
            "409": {},
            "422": {},
            "503": {},
          },
        },
      },
    },
  })
  expect(JSON.stringify(spec)).not.toMatch(/8 jeruk|local-3-a|Memompa ban/)
})

const oranges = {
  attemptId: "oranges-1",
  pathId: "b-mtk",
  levelId: "b-mtk-1",
  revision: 1,
  answers: [
    { questionId: "four", input: ["8 jeruk"] },
    { questionId: "equal", input: ["3 × 2", "2 + 2 + 2"] },
    { questionId: "five", input: ["10"] },
  ],
} as const

async function submit(body: object, learner: Learner = 3) {
  return exports.default.fetch("https://zhafir.test/quiz/submissions", {
    method: "POST",
    headers: { "content-type": "application/json", ...(await learnerHeaders(learner)) },
    body: JSON.stringify({ expectedGrade: gradeFor(learner), ...body }),
  })
}

it("grades Kebun jeruk from the saved answers and the grade 3 placement", async () => {
  const response = await submit(oranges)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    attemptId: "oranges-1",
    firstCorrect: 3,
    total: 3,
    stars: 3,
    earnedXp: 35,
    levelXp: 35,
  })
})

it("returns one stable receipt on retry, and pays nothing for a replay", async () => {
  const first = await (await submit(oranges)).json()
  const again = await (await submit(oranges)).json()
  expect(again).toEqual(first)
  const replay = await submit({ ...oranges, attemptId: "replay" })
  expect(replay.status).toBe(200)
  expect(await replay.json()).toMatchObject({ earnedXp: 0, levelXp: 35 })
})

it("credits a level only once across concurrent submissions and keeps siblings separate", async () => {
  const receipts = await Promise.all(
    Array.from({ length: 5 }, async (_, i) => {
      const res = await submit({ ...oranges, attemptId: "race-" + i })
      expect(res.status).toBe(200)
      return res.json<{ earnedXp: number }>()
    }),
  )
  expect(receipts.map((r) => r.earnedXp).sort()).toEqual([0, 0, 0, 0, 35])
  const sibling = await submit({ ...oranges, attemptId: "race-0" }, "sibling")
  expect(await sibling.json()).toMatchObject({ earnedXp: 35, levelXp: 35 })
})

it("refuses to overwrite an attempt with a different answer sequence", async () => {
  const original = await (await submit(oranges)).json()
  const changed = await submit({ ...oranges, answers: oranges.answers.toReversed() })
  expect(changed.status).toBe(409)
  expect(await changed.json()).toEqual({ code: "AttemptIdReused" })
  expect(await (await submit(oranges)).json()).toEqual(original)
})

const [four, equal, five] = oranges.answers
const miss = { questionId: "four", input: ["6 jeruk"] }

it("accepts a different draw, an unordered multiple choice and a normalized number", async () => {
  const response = await submit({
    ...oranges,
    answers: [
      { questionId: "baskets", input: ["4 jeruk", "6 jeruk", "8 jeruk"] },
      { ...equal, input: equal.input.toReversed() },
      { ...five, input: [" 010 "] },
    ],
  })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ firstCorrect: 3, earnedXp: 35 })
})

it("counts only the first round for stars but pays the regular cap after corrections", async () => {
  const response = await submit({ ...oranges, answers: [miss, equal, five, miss, four] })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ firstCorrect: 2, total: 3, stars: 1, earnedXp: 35 })
})

it.each([
  [four, equal],
  [miss, equal, five],
  [four, four, five],
  [four, equal, { ...five, questionId: "other" }],
  [four, equal, five, five],
  [miss, equal, five, equal, four],
  [miss, four, equal, five],
  [four, { ...equal, input: ["3 × 2", "3 × 2"] }, five, equal],
  [{ ...four, input: ["30 jeruk"] }, equal, five, four],
  [four, equal, { ...five, input: ["10.5"] }, five],
  [four, equal, { questionId: "baskets", input: ["6 jeruk", "4 jeruk", "8 jeruk"] }],
])(
  "rejects invalid or incomplete answer sequences %# without reserving the attempt ID",
  async (...answers) => {
    const invalid = await submit({ ...oranges, answers })
    expect(invalid.status).toBe(422)
    const accepted = await submit(oranges)
    expect(await accepted.json()).toMatchObject({ earnedXp: 35 })
  },
)

function bike(attemptId: string, times: number[]) {
  return {
    attemptId,
    pathId: "b-bhs",
    levelId: "b-bhs-1",
    revision: 1,
    answers: [
      { questionId: "bike", input: ["Sepeda"], elapsedMs: times[0] },
      { questionId: "care", input: ["Memeriksa rem", "Memompa ban"], elapsedMs: times[1] },
      { questionId: "part", input: [" Ban "], elapsedMs: times[2] },
    ],
  }
}

it("awards 23 of 35 XP for two answers before 90 seconds, then only the improvement", async () => {
  const late = bike("ride-1", [10000, 89999, 90000])
  const receipt = await (await submit(late)).json()
  expect(receipt).toMatchObject({ firstCorrect: 2, total: 3, stars: 1, earnedXp: 23, levelXp: 23 })
  const fast = await submit(bike("ride-2", [10000, 20000, 89999]))
  expect(await fast.json()).toMatchObject({ firstCorrect: 3, stars: 3, earnedXp: 12, levelXp: 35 })
  const slower = await submit(bike("ride-3", [10000, 90000, 91000]))
  expect(await slower.json()).toMatchObject({ firstCorrect: 1, earnedXp: 0, levelXp: 35 })
  expect(await (await submit(late)).json()).toEqual(receipt)
  expect((await submit(bike("ride-1", [1000, 2000, 3000]))).status).toBe(409)
})

it("upgrades existing receipts once per level without inventing streak days", async () => {
  await reset()
  const migrations = inject("migrations")
  await applyD1Migrations(env.DB, migrations.slice(0, 6))
  const headers = await learnerHeaders()
  const id = headers["x-child-id"]
  const token = headers.authorization.slice(7)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO publications (revision,digest) VALUES (1,'legacy')"),
    env.DB.prepare("INSERT INTO maps VALUES (1,3,'math',1,'{}')"),
    env.DB.prepare("INSERT INTO lesson_packages VALUES (1,'one','{}')"),
    env.DB.prepare("INSERT INTO placements VALUES (1,3,'math','one',1,35)"),
    ...["first", "replay"].map(attempt =>
      env.DB.prepare("INSERT INTO receipts VALUES (?, ?, 3,'math','one',1,zeroblob(32),0,3,1,0,0)")
        .bind(id, attempt)),
  ])
  await applyD1Migrations(env.DB, migrations)
  const result = await request("/family/children/" + id + "/rewards", undefined, token)
  expect(await result.json()).toMatchObject({ balance: 10, days: [], owned: [] })
})

it("credits zero-XP completions once and keeps original offline days on retries", async () => {
  const headers = await learnerHeaders()
  const path = "/family/children/" + headers["x-child-id"] + "/rewards"
  const token = headers.authorization.slice(7)
  const late = { ...bike("late", [90000, 91000, 92000]), completedDay: 20001 }
  await Promise.all([submit(late), submit(late), submit({ ...late, attemptId: "race" })])
  await submit({ ...late, attemptId: "yesterday", completedDay: 20000 })
  await submit({ ...late, attemptId: "future", completedDay: 99999 })
  await submit(oranges)
  const result = await request(path, undefined, token)
  expect(result.status).toBe(200)
  expect(await result.json()).toMatchObject({ balance: 20, days: [20000, 20001] })
  expect((await submit({ ...late, completedDay: 20002 })).status).toBe(409)
  expect((await request(path, undefined, await signIn("other@example.test"))).status).toBe(404)
})

it("charges only once across devices and cannot spend the same coins twice", async () => {
  await submit(oranges)
  await submit(bike("late", [90000, 91000, 92000]))
  const headers = await learnerHeaders()
  const base = "/family/children/" + headers["x-child-id"]
  const first = headers.authorization.slice(7)
  const second = await signIn()
  const buy = (item: string, price: number, token: string) =>
    request(base + "/purchases", { item, price }, token)
  expect((await buy("crown", 1, first)).status).toBe(409)
  const results = await Promise.all([buy("bow", 10, first), buy("hat", 20, second)])
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
  const bow = results[0]!.status === 200
  const retry = await buy(bow ? "bow" : "hat", bow ? 10 : 20, second)
  const expected = { balance: bow ? 10 : 0, owned: [bow ? "bow" : "hat"] }
  expect(await retry.json()).toMatchObject(expected)
  expect(await (await request(base + "/rewards", undefined, first)).json()).toMatchObject(expected)
  const sibling = (await learnerHeaders("sibling"))["x-child-id"]
  expect(await (await request("/family/children/" + sibling + "/rewards", undefined, first)).json())
    .toMatchObject({ balance: 0, owned: [] })
})

it("allows a timed level to finish after expiry with zero XP", async () => {
  const finished = await submit(bike("late", [90000, 91000, 92000]))
  expect(finished.status).toBe(200)
  expect(await finished.json()).toMatchObject({ firstCorrect: 0, earnedXp: 0, levelXp: 0 })
})

it("excludes a corrected first answer even when the correction is on time", async () => {
  const quiz = bike("fix", [10000, 20000, 30000])
  quiz.answers[0]!.input = ["Buku"]
  quiz.answers.push({ questionId: "bike", input: ["Sepeda"], elapsedMs: 40000 })
  const res = await submit(quiz)
  expect(await res.json()).toMatchObject({ firstCorrect: 2, earnedXp: 23 })
})

it.each([
  [1, 2],
  [2000, 1000, 3000],
])("requires nondecreasing elapsed time on each timed answer %#", async (...times) => {
  const res = await submit(bike("invalid", times))
  expect(res.status).toBe(422)
})

const sharing = {
  attemptId: "share-1",
  pathId: "b-mtk",
  levelId: "b-mtk-2",
  revision: 1,
  answers: [
    { questionId: "share", input: ["3"] },
    { questionId: "fair", input: ["Salah"] },
  ],
}

it("unlocks Berbagi rata only for the profile that finished Kebun jeruk", async () => {
  const locked = await submit(sharing)
  expect(locked.status).toBe(409)
  expect(await locked.json()).toEqual({ code: "LevelLocked" })
  expect((await submit(oranges)).status).toBe(200)
  const finished = await submit(sharing)
  expect(await finished.json()).toMatchObject({
    firstCorrect: 2,
    total: 2,
    earnedXp: 15,
    levelXp: 15,
  })
  expect((await submit(sharing, "sibling")).status).toBe(409)
})

it("selects the grade 4 path for the shared quiz bank from the profile", async () => {
  expect((await submit(oranges, 4)).status).toBe(404)
  const response = await submit({ ...oranges, pathId: "4-mtk" }, 4)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ earnedXp: 35 })
})

it.each([
  { profileId: "adi" },
  { grade: 4 },
  { expectedGrade: undefined },
  { expectedGrade: 7 },
  { earnedXp: 9999 },
  { stars: 3 },
  { attemptId: "" },
  { attemptId: "a".repeat(65) },
  { attemptId: "a b" },
  { revision: 0 },
  { revision: 1.5 },
  { answers: [] },
  { answers: Array(101).fill(four) },
  { answers: [{ ...four, onTime: true }, equal, five] },
  { answers: [{ ...four, input: [] }] },
  { answers: [{ ...four, elapsedMs: -1 }] },
  { answers: [{ ...four, elapsedMs: 2.5 }] },
])("rejects malformed or client-controlled fields %#", async (change) => {
  const res = await submit({ ...oranges, ...change })
  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ status: 400 })
})

it("requires an authenticated child profile for quiz submission", async () => {
  const missing = await exports.default.fetch("https://zhafir.test/quiz/submissions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(oranges),
  })
  expect(missing.status).toBe(401)
  expect((await request("/quiz/submissions", oranges, "unknown")).status).toBe(401)
})

it.each([{ revision: 2 }, { levelId: "missing" }, { pathId: "b-bhs" }])(
  "rejects unknown quiz placements or revisions %#",
  async (invalid) => {
    const res = await submit({ ...oranges, ...invalid })
    expect(res.status).toBe(404)
  },
)

it("shares one receipt across concurrent retries and caps concurrent improvements", async () => {
  const first = bike("first", [1000, 90000, 90000])
  const retries = await Promise.all(
    Array.from({ length: 3 }, async () => (await submit(first)).json()),
  )
  for (const receipt of retries) expect(receipt).toMatchObject({ earnedXp: 11, levelXp: 11 })
  const improvements = await Promise.all([
    submit(bike("better", [1000, 2000, 90000])),
    submit(bike("best", [1000, 2000, 3000])),
  ])
  const receipts = await Promise.all(improvements.map((r) => r.json<{ earnedXp: number }>()))
  expect(receipts.reduce((sum, r) => sum + r.earnedXp, 0)).toBe(24)
  expect(await (await submit(first)).json()).toEqual(retries[0])
})

it("keeps storage errors private and retryable if D1 is uninitialized", async () => {
  await learnerHeaders()
  await reset()
  for (const response of [await get("/subjects?grade=3"), await submit(oranges)]) {
    expect(response.status).toBe(503)
    expect(await response.text()).not.toMatch(/D1_ERROR|no such table|SELECT|INSERT/)
  }
})

it("keeps a queued grade 3 quiz from awarding grade 4 XP on a shared path", async () => {
  const headers = await learnerHeaders(3)
  const token = headers.authorization.slice("Bearer ".length)
  const change = (grade: number) =>
    request("/family/children/" + headers["x-child-id"], { pin, grade }, token, "PATCH")
  const saved = bike("shared", [1000, 2000, 3000])
  expect((await change(4)).status).toBe(204)
  const conflict = await submit(saved)
  expect(conflict.status).toBe(409)
  expect(await conflict.json()).toEqual({ code: "GradeChanged" })
  expect(await (await request("/family", undefined, token)).json()).toMatchObject({
    children: [{ grade: 4, xp: 0 }],
  })
  expect((await change(3)).status).toBe(204)
  expect(await (await submit(saved)).json()).toMatchObject({ earnedXp: 35 })
  expect((await change(4)).status).toBe(204)
  const reused = await submit({ ...saved, expectedGrade: 4 })
  expect(await reused.json()).toEqual({ code: "AttemptIdReused" })
})

it("returns private quiz history across sessions with one summary per confirmed attempt", async () => {
  const id = (await learnerHeaders())["x-child-id"]
  const token = await signIn()
  const history = (child = id, bearer = token) =>
    request("/family/children/" + child + "/history", undefined, bearer)
  expect((await history(id, "invalid")).status).toBe(401)
  expect(await (await history()).json()).toEqual({ attempts: [] })
  const late = bike("late", [90000, 91000, 92000])
  await submit(late)
  await submit(late)
  await submit(bike("fast", [1000, 2000, 3000]))
  const response = await history()
  expect(response.headers.get("cache-control")).toContain("no-store")
  const level = {
    grade: 3,
    pathId: "b-bhs",
    levelId: "b-bhs-1",
    revision: 1,
    subject: "Bahasa Indonesia",
    level: 1,
    title: "Sepeda Raka",
    total: 3,
  }
  expect(await response.json()).toEqual({
    attempts: [
      { ...level, attemptId: "fast", firstCorrect: 3, stars: 3, earnedXp: 35 },
      { ...level, attemptId: "late", firstCorrect: 0, stars: 1, earnedXp: 0 },
    ],
  })
  const sibling = (await learnerHeaders("sibling"))["x-child-id"]
  expect(await (await history(sibling)).json()).toEqual({ attempts: [] })
  expect((await history(id, await signIn("other@example.test"))).status).toBe(404)
})

it("restores completed levels by child and grade even at zero XP and returns only each level's bests", async () => {
  const headers = await learnerHeaders(3)
  const id = headers["x-child-id"]
  const token = headers.authorization.slice("Bearer ".length)
  const progress = (child = id, bearer = token) =>
    request("/family/children/" + child + "/progress", undefined, bearer)
  expect((await progress(id, "invalid")).status).toBe(401)
  expect((await progress("nonexistent")).status).toBe(404)
  expect(await (await progress()).json()).toEqual({ levels: [] })
  await submit(bike("timeout", [90000, 91000, 92000]))
  const snapshot = await progress()
  expect(snapshot.headers.get("cache-control")).toContain("no-store")
  const path = { grade: 3, pathId: "b-bhs", levelId: "b-bhs-1" }
  expect(await snapshot.json()).toEqual({ levels: [{ ...path, bestXp: 0, bestStars: 1 }] })
  await submit(bike("fast", [1000, 3000, 5000]))
  await submit(bike("replay", [90000, 90000, 91000]))
  expect(await (await progress()).json()).toEqual({
    levels: [{ ...path, bestXp: 35, bestStars: 3 }],
  })
  const sibling = await learnerHeaders("sibling")
  expect(await (await progress(sibling["x-child-id"])).json()).toEqual({ levels: [] })
  const edit = await request("/family/children/" + id, { pin, grade: 4 }, token, "PATCH")
  expect(edit.status).toBe(204)
  await submit({ ...bike("fourth", [1000, 90000, 90000]), expectedGrade: 4 })
  const rewards = await request("/family/children/" + id + "/rewards", undefined, token)
  expect(await rewards.json()).toMatchObject({ balance: 20 })
  expect(await (await progress()).json()).toEqual({
    levels: [
      { ...path, bestXp: 35, bestStars: 3 },
      { ...path, grade: 4, bestXp: 11, bestStars: 1 },
    ],
  })
})
