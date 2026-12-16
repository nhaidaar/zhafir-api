import { env } from "cloudflare:workers"
import { count, eq } from "drizzle-orm"
import { Effect } from "effect"
import { packages } from "../src/database/schema"
import { Database } from "../src/database/service"
import sample from "../content/catalog.json"
import { readCatalog } from "../src/modules/curriculum/service"
import { publish } from "../src/modules/curriculum/controller"
import { catalogSql } from "../scripts/catalog-sql"
import { expect, it } from "vitest"
import worker from "../src/staging"

const origin = "https://api.zhafir-staging.naufal.work"
const get = (path: string) => worker.fetch(new Request(origin + path))

it("exposes only health and grade-specific catalog reads on staging", async () => {
  expect(await (await get("/health")).json()).toEqual({ status: "ok" })
  expect(await (await get("/subjects?grade=3")).text()).toContain("b-mtk")
  const map = await (await get("/paths/b-mtk?grade=3")).json()
  expect(map).toMatchObject({ revision: 1, levels: [{ position: 1 }, { position: 2 }] })
  expect(JSON.stringify(map)).not.toContain("correctIndex")
  expect((await get("/paths/b-mtk?grade=1")).status).toBe(404)
  const spec = await (await get("/openapi.json")).json<{ paths: object }>()
  expect(Object.keys(spec.paths).sort()).toEqual(["/health", "/paths/{pathId}", "/subjects"])
  const response = await worker.fetch(
    new Request(origin + "/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "parent@example.test" }),
    }),
  )
  expect(response.status).toBe(404)
})

it("imports all staging packages without changing an earlier publication", async () => {
  const draft = structuredClone(sample)
  draft.revision++
  draft.levels[0]!.title = "Rubi's quiz? '); --"
  const catalog = readCatalog(draft)
  const sql = await catalogSql(catalog)
  const load = () =>
    env.DB.batch(
      sql
        .trim()
        .split("\n")
        .map((line) => env.DB.prepare(line)),
    )
  await load()
  expect(await publish(env.DB, catalog)).toEqual({ status: "unchanged", revision: 2 })
  const rows = await Effect.runPromise(
    Effect.gen(function* () {
      const { db } = yield* Database
      return yield* db
        .select()
        .from(packages)
        .where(eq(packages.revision, 2))
        .orderBy(packages.levelId)
    }).pipe(Effect.provide(Database.layer(env.DB))),
  )
  expect(rows.map((row) => row.content)).toEqual(
    [...catalog.levels].sort((a, b) => a.id.localeCompare(b.id)),
  )
  const map = await (await get("/paths/b-mtk?grade=3")).json()
  expect(map).toMatchObject({ revision: 2, levels: [{ position: 1 }, { position: 2 }] })
  await expect(load()).rejects.toThrow(/UNIQUE/)
  const [original] = await Effect.runPromise(
    Effect.gen(function* () {
      const { db } = yield* Database
      return yield* db.select({ total: count() }).from(packages).where(eq(packages.revision, 1))
    }).pipe(Effect.provide(Database.layer(env.DB))),
  )
  expect(original?.total).toBe(33)
})
