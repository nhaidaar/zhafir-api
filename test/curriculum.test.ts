import { env, exports } from "cloudflare:workers"
import { expect, it } from "vitest"
import sample from "../content/catalog.json"
import { readCatalog } from "../src/content"
import { publish } from "../src/publish"

const get = (path: string, token?: string) =>
  exports.default.fetch("https://zhafir.test" + path, {
    headers: token ? { authorization: "Bearer " + token } : {},
  })

it("serves ordered map previews without lesson answers", async () => {
  const response = await get("/paths/b-mtk?grade=3")
  expect(response.status).toBe(200)
  const map = await response.json()
  expect(map).toEqual({
    grade: 3,
    pathId: "b-mtk",
    revision: 1,
    phase: "B",
    element: "Bilangan",
    objective:
      "Memakai perkalian dan pembagian bilangan cacah sampai 100 dalam masalah sehari-hari.",
    subject: { id: "mtk", name: "Matematika", art: "sempoa" },
    topic: null,
    levels: [
      { id: "b-mtk-1", title: "Kebun jeruk", art: "kebun-jeruk", position: 1, xp: 35 },
      { id: "b-mtk-2", title: "Berbagi rata", art: "berbagi-rata", position: 2, xp: 15 },
    ],
  })
})

it("keeps the grade 4 extension separate and retains IPAS topic illustrations", async () => {
  expect((await get("/paths/b-mtk?grade=4")).status).toBe(404)
  const map = await (await get("/paths/4-mtk?grade=4")).json<{ levels: unknown[] }>()
  expect(map.levels).toHaveLength(9)
  expect(map.levels[0]).toMatchObject({ id: "b-mtk-1" })
  const topic = await (await get("/paths/b-alam?grade=3")).json()
  expect(topic).toMatchObject({ topic: { name: "Alam", left: "es-batu", right: "rotasi" } })
})

it("updates the subject catalog and path in the same publication", async () => {
  const next = structuredClone(sample)
  next.revision = 2
  next.subjects[0]!.name = "Matematika baru"
  next.paths.find((p) => p.id === "b-mtk")!.levels.push({ id: "4-mtk-3", xp: 45 })
  await publish(env.DB, readCatalog(next))
  const subjects = await (await get("/subjects?grade=3")).json<{ subjects: unknown[] }>()
  expect(subjects.subjects[0]).toMatchObject({
    name: "Matematika baru",
    paths: [{ id: "b-mtk", levelCount: 3 }],
  })
  const map = await (
    await get("/paths/b-mtk?grade=3")
  ).json<{ revision: number; levels: unknown[] }>()
  expect(map.revision).toBe(2)
  expect(map.levels[2]).toMatchObject({ id: "4-mtk-3", xp: 45 })
})

const orchard = "/paths/b-mtk/levels/b-mtk-1"
it("downloads the exact lesson, practice, offline feedback and placement", async () => {
  const response = await get(orchard + "?revision=1", "local-3-a")
  expect(response.status).toBe(200)
  expect(response.headers.get("cache-control")).toContain("no-store")
  const level = sample.levels.find((l) => l.id === "b-mtk-1")
  expect(await response.json()).toEqual({
    schemaVersion: 1,
    revision: 1,
    grade: 3,
    pathId: "b-mtk",
    position: 1,
    xp: 35,
    ...level,
  })
})

it("limits offline answer keys to a known learner on their own unlocked path", async () => {
  expect((await get(orchard)).status).toBe(401)
  expect((await get(orchard, "local-4-a")).status).toBe(404)
  expect((await get(orchard + "?revision=0", "local-3-a")).status).toBe(400)
  expect((await get(orchard + "?revision=2", "local-3-a")).status).toBe(404)
  const locked = await get("/paths/b-mtk/levels/b-mtk-2", "local-3-a")
  expect(locked.status).toBe(409)
  expect(await locked.json()).toEqual({ code: "LevelLocked" })
})

function submit(
  levelId: string,
  pathId: string,
  answers: { questionId: string; input: string[]; elapsedMs?: number }[],
  attemptId: string,
  token = "local-3-a",
  revision = 1,
) {
  return exports.default.fetch("https://zhafir.test/quiz/submissions", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ levelId, pathId, answers, attemptId, revision }),
  })
}

const citrus = [
  { questionId: "four", input: ["8 jeruk"] },
  { questionId: "equal", input: ["3 × 2", "2 + 2 + 2"] },
  { questionId: "five", input: ["10"] },
]

it("keeps downloaded questions and rewards stable while a new release changes both", async () => {
  const next = structuredClone(sample)
  next.revision = 2
  const revised = next.levels.find((l) => l.id === "b-mtk-1")!
  revised.quiz.questions.find((q) => q.id === "five")!.answers = ["12"]
  revised.quiz.questions.find((q) => q.id === "five")!.prompt = "6 × 2 = ___"
  next.paths.find((p) => p.id === "b-mtk")!.levels[0]!.xp = 45
  await publish(env.DB, readCatalog(next))
  expect(await (await get(orchard, "local-3-a")).json()).toMatchObject({ xp: 45, revision: 2 })
  expect(await (await get(orchard + "?revision=1", "local-3-a")).json()).toMatchObject({
    xp: 35,
    revision: 1,
  })
  const old = await submit("b-mtk-1", "b-mtk", citrus, "saved")
  expect(await old.json()).toMatchObject({ earnedXp: 35 })
  const stale = await submit("b-mtk-1", "b-mtk", citrus, "new", "local-3-a", 2)
  expect(stale.status).toBe(422)
  const fixed = citrus.with(2, { questionId: "five", input: ["12"] })
  const improved = await submit("b-mtk-1", "b-mtk", fixed, "new", "local-3-a", 2)
  expect(await improved.json()).toMatchObject({ earnedXp: 10, levelXp: 45 })
  const retry = await submit("b-mtk-1", "b-mtk", citrus, "saved")
  expect(await retry.json()).toMatchObject({ earnedXp: 35, levelXp: 35 })
  expect((await get("/paths/b-mtk/levels/b-mtk-2", "local-3-a")).status).toBe(200)
  expect((await get("/paths/b-mtk/levels/b-mtk-2", "local-3-b")).status).toBe(409)
})

it.each([1, 2, 3, 4, 5, 6])(
  "downloads and completes every published placement in grade %i",
  async (grade) => {
    const token = "local-" + grade + "-a"
    const catalog = readCatalog(sample)
    for (const path of catalog.paths.filter((p) => p.grades.includes(grade))) {
      const route = await get("/paths/" + path.id + "?grade=" + grade)
      expect(route.status).toBe(200)
      const { levels } = await route.json<{ levels: { id: string }[] }>()
      expect(levels.map((l) => l.id)).toEqual(path.levels.map((l) => l.id))
      for (const [index, stop] of path.levels.entries()) {
        const level = catalog.levels.find((l) => l.id === stop.id)!
        const response = await get("/paths/" + path.id + "/levels/" + stop.id, token)
        expect(response.status, stop.id + " download").toBe(200)
        expect(await response.json()).toEqual({
          schemaVersion: 1,
          revision: 1,
          grade,
          pathId: path.id,
          position: index + 1,
          xp: stop.xp,
          ...level,
        })
        const { questions, count = questions.length, seconds } = level.quiz
        const answers = questions.slice(0, count).map((q, i) => {
          let input = [...q.answers]
          if (q.type === "counting")
            input = Array.from({ length: Number(q.answers[0]) }, (_, index) => String(index + 1))
          if (q.type === "fill_blank")
            input = q.mode === "tiles" ? q.answers[0].split("") : [q.answers[0]]
          return { questionId: q.id, input, elapsedMs: seconds ? (i + 1) * 1000 : undefined }
        })
        const completed = await submit(stop.id, path.id, answers, stop.id, token)
        expect(completed.status, stop.id + " submission").toBe(200)
        expect(await completed.json()).toMatchObject({
          firstCorrect: count,
          total: count,
          stars: 3,
          earnedXp: stop.xp,
        })
      }
    }
  },
)

it("accepts both Indonesian and point decimals and rejects a malformed decimal even if corrected", async () => {
  const first = { questionId: "decimal", input: [" 0.250 "] }
  const rest = [
    { questionId: "half", input: ["1/2"] },
    { questionId: "equal", input: ["2/8", "1/4"] },
  ]
  const good = await submit("c-mtk-1", "c-mtk", [first, ...rest], "decimal", "local-5-a")
  expect(good.status).toBe(200)
  const malformed = await submit(
    "c-mtk-1",
    "c-mtk",
    [{ ...first, input: ["1.2.3"] }, ...rest, first],
    "broken",
    "local-5-a",
  )
  expect(malformed.status).toBe(422)
})

it("accepts distinct counting tokens and rejects answers outside the word bank", async () => {
  const count = { questionId: "four", input: ["6", "3", "2", "1"] }
  const choose = { questionId: "six", input: ["6 jeruk"] }
  const bank = { questionId: "three", input: ["3"] }
  const chosen = await submit("a-mtk-1", "a-mtk", [count, choose, bank], "count", "local-1-a")
  expect(chosen.status).toBe(200)
  for (const input of [
    ["1", "1", "2", "3"],
    ["1", "2", "3", "7"],
  ]) {
    const bad = await submit(
      "a-mtk-1",
      "a-mtk",
      [{ ...count, input }, choose, bank, count],
      "retry",
      "local-1-a",
    )
    expect(bad.status).toBe(422)
  }
  const bad = await submit(
    "a-mtk-1",
    "a-mtk",
    [count, choose, { ...bank, input: [" 3 "] }],
    "word",
    "local-1-a",
  )
  expect(bad.status).toBe(422)
})

it("requires the same letter tiles, including repeats, and counts a corrected order only once", async () => {
  const bird = { questionId: "bird", input: ["Burung"] }
  const name = { questionId: "name", input: ["K", "I", "K", "I"] }
  const drink = { questionId: "drink", input: ["Memberi minum"] }
  const invalid = await submit(
    "a-bhs-1",
    "a-bhs",
    [bird, { ...name, input: ["K", "I", "I", "I"] }, drink, name],
    "invalid",
    "local-1-a",
  )
  expect(invalid.status).toBe(422)
  const corrected = await submit(
    "a-bhs-1",
    "a-bhs",
    [bird, { ...name, input: ["K", "K", "I", "I"] }, drink, name],
    "tiles",
    "local-1-a",
  )
  expect(await corrected.json()).toMatchObject({ firstCorrect: 2, stars: 1 })
})

it("uses the published draw order, timer and passing threshold for each revision", async () => {
  const next = structuredClone(sample)
  next.revision = 2
  Object.assign(next.levels.find((l) => l.id === "b-mtk-1")!.quiz, {
    count: 3,
    passPercent: 66,
    shuffle: false,
    seconds: 90,
  })
  await publish(env.DB, readCatalog(next))
  const round = citrus.map((a, i) => ({ ...a, elapsedMs: (i + 1) * 30000 }))
  expect(
    (
      await submit(
        "b-mtk-1",
        "b-mtk",
        round.toReversed().map((a, i) => ({ ...a, elapsedMs: 1000 * (i + 1) })),
        "out-of-order",
        "local-3-a",
        2,
      )
    ).status,
  ).toBe(422)
  const missed = round.with(0, { questionId: "four", input: ["6 jeruk"], elapsedMs: 30000 })
  const result = await submit("b-mtk-1", "b-mtk", missed, "threshold", "local-3-a", 2)
  expect(result.status).toBe(200)
  expect(await result.json()).toMatchObject({ firstCorrect: 1, earnedXp: 11 })
  const extra = await submit(
    "b-mtk-1",
    "b-mtk",
    [...missed, { ...round[0]!, elapsedMs: 90000 }],
    "extra",
    "local-3-a",
    2,
  )
  expect(extra.status).toBe(422)
})

it("keeps a retired map available only by its download revision", async () => {
  const next = structuredClone(sample)
  next.revision = 2
  next.paths = next.paths.filter((path) => path.id !== "b-mtk")
  await publish(env.DB, readCatalog(next))
  expect((await get("/paths/b-mtk?grade=3")).status).toBe(404)
  expect((await get(orchard, "local-3-a")).status).toBe(404)
  expect((await get(orchard + "?revision=1", "local-3-a")).status).toBe(200)
  const result = await submit("b-mtk-1", "b-mtk", citrus, "offline")
  expect(await result.json()).toMatchObject({ earnedXp: 35 })
})

it("describes map and level downloads without exposing answers and rejects ambiguous revisions", async () => {
  const spec = await (await get("/openapi.json")).json()
  expect(spec).toMatchObject({
    paths: {
      "/paths/{pathId}": { get: { responses: { "200": {}, "400": {}, "404": {} } } },
      "/paths/{pathId}/levels/{levelId}": {
        get: {
          security: [{ bearer: [] }],
          responses: { "200": {}, "401": {}, "404": {}, "409": {} },
        },
      },
    },
  })
  expect(JSON.stringify(spec)).not.toContain("8 jeruk")
  for (const revision of ["-1", "1&revision=2", "1.0", "1e0", "01", "", "9007199254740992"]) {
    expect((await get(orchard + "?revision=" + revision, "local-3-a")).status, revision).toBe(400)
  }
})

it("accepts a published level with a new ID, using its own XP cap and position", async () => {
  const next = structuredClone(sample)
  next.revision = 2
  const original = next.levels.find((l) => l.id === "b-mtk-1")!
  next.levels.push({ ...original, id: "new-math", title: "Kebun baru" })
  next.paths.find((p) => p.id === "b-mtk")!.levels.unshift({ id: "new-math", xp: 20 })
  await publish(env.DB, readCatalog(next))
  const level = await get("/paths/b-mtk/levels/new-math", "local-3-a")
  expect(await level.json()).toMatchObject({ id: "new-math", xp: 20, revision: 2 })
  expect((await get(orchard, "local-3-a")).status).toBe(409)
  const completed = await submit("new-math", "b-mtk", citrus, "earned", "local-3-a", 2)
  expect(await completed.json()).toMatchObject({ earnedXp: 20 })
  expect((await get(orchard, "local-3-a")).status).toBe(200)
})
