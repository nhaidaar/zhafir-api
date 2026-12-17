import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

test("checks the standalone curriculum before publishing", () => {
  const output = execFileSync("bun", ["run", "--silent", "content:check"], { encoding: "utf8" })
  assert.deepEqual(JSON.parse(output), {
    status: "valid",
    revision: 2,
    paths: 26,
    placements: 59,
    levels: 33,
    questions: 83,
  })
})

const sample = JSON.parse(readFileSync("content/catalog.json", "utf8"))

function runWith(t, catalog, action = "check") {
  const dir = mkdtempSync(join(tmpdir(), "zhafir-content-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "input.json")
  writeFileSync(file, JSON.stringify(catalog))
  return spawnSync("bun", ["scripts/content.mjs", action, file], { encoding: "utf8" })
}

test("names a missing lesson before a broken map can be published", (t) => {
  const draft = structuredClone(sample)
  draft.paths[0].levels[0].id = "gone"
  const result = runWith(t, draft)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /a-mtk.*gone/)
})

for (const [label, change, detail] of [
  ["negative coins", (c) => (c.paths[0].levels[0].coins = -1), /coins/],
  ["a repeated lesson ID", (c) => c.levels.push(c.levels[0]), /repeats a-mtk-1/],
  ["duplicate grade paths", (c) => c.paths[0].grades.push(1), /repeats 1\/a-mtk/],
  ["a phase mismatch", (c) => c.paths[0].grades.push(3), /wrong phase/],
  ["an unsafe illustration", (c) => (c.levels[0].lesson.artwork[0] = "../oops"), /artwork/],
  ["an unknown activity", (c) => (c.levels[0].lesson.scene = "script"), /scene/],
  [
    "an invalid practice answer",
    (c) => (c.levels[0].lesson.correctIndex = 9),
    /a-mtk-1.*correctIndex/,
  ],
  [
    "repeated follow-up options",
    (c) => (c.levels.find((l) => l.lesson.followUps).lesson.followUps[0].choices = ["A", "A"]),
    /repeats A/,
  ],
]) {
  test("refuses " + label, (t) => {
    const draft = structuredClone(sample)
    change(draft)
    const result = runWith(t, draft)
    assert.equal(result.status, 1)
    assert.match(result.stderr, detail)
  })
}

for (const [label, change, detail] of [
  ["a draw bigger than the bank", (l) => (l.quiz.count = 5), /a-mtk-1.*count/],
  [
    "duplicate IDs in a quiz",
    (l) => l.quiz.questions.push(l.quiz.questions[0]),
    /a-mtk-1.*repeats four/,
  ],
  [
    "a choice missing from the options",
    (l) => (l.quiz.questions[1].answers = ["11 jeruk"]),
    /a-mtk-1.*six/,
  ],
  ["an impossible count", (l) => (l.quiz.questions[0].answers = ["8"]), /a-mtk-1.*four/],
  ["a blank quiz option", (l) => (l.quiz.questions[1].options[0] = " "), /options/],
  ["an unsupported game type", (l) => (l.quiz.questions[0].type = "custom"), /type/],
  ["an unrecognized quiz setting", (l) => (l.quiz.timeLimit = 50), /timeLimit/],
  [
    "invalid decimal answers",
    (l) => Object.assign(l.quiz.questions[3], { mode: "decimal", answers: ["0,2.5"] }),
    /a-mtk-1.*three/,
  ],
]) {
  test("rejects " + label, (t) => {
    const draft = structuredClone(sample)
    change(draft.levels[0])
    const result = runWith(t, draft)
    assert.equal(result.status, 1)
    assert.match(result.stderr, detail)
  })
}

test("publishes locally once and protects that revision from a different document", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "zhafir-d1-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"))
  config.d1_databases[0].migrations_dir = join(process.cwd(), "migrations")
  writeFileSync(join(cwd, "wrangler.jsonc"), JSON.stringify(config))
  execFileSync(
    join(process.cwd(), "node_modules/.bin/wrangler"),
    ["d1", "migrations", "apply", "DB", "--local"],
    { cwd, stdio: "pipe" },
  )
  function publish(input, action = "publish") {
    writeFileSync(join(cwd, "draft.json"), JSON.stringify(input))
    return spawnSync(
      "bun",
      [join(process.cwd(), "scripts/content.mjs"), action, "draft.json"],
      { cwd, encoding: "utf8" },
    )
  }
  const broken = structuredClone(sample)
  broken.levels[0].lesson.correctIndex = 42
  const rejected = publish(broken)
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /correctIndex/)
  const initial = publish(sample)
  assert.equal(initial.status, 0, initial.stderr)
  assert.equal(JSON.parse(initial.stdout).status, "published")
  assert.equal(JSON.parse(publish(sample).stdout).status, "unchanged")
  const edited = structuredClone(sample)
  edited.levels[0].title = "Jeruk"
  const conflict = publish(edited)
  assert.equal(conflict.status, 1)
  assert.match(conflict.stderr, /revision 2/i)
  edited.revision = 3
  assert.equal(JSON.parse(publish(edited).stdout).status, "published")
  assert.equal(publish(sample).status, 1)
  const seed = publish(sample, "seed")
  assert.equal(seed.status, 0, seed.stderr)
  assert.equal(JSON.parse(seed.stdout).status, "unchanged")
  assert.equal(JSON.parse(seed.stdout).revision, 3)
  assert.equal(JSON.parse(publish(edited).stdout).status, "unchanged")
})
