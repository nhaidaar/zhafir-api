import { Context, Effect, Layer } from "effect"
import { Database } from "../../database/service"
import * as data from "./data"
import { PathNotFound } from "./error"
import type { Subject } from "./schema"

const make = Effect.gen(function* () {
  const { db } = yield* Database
  return {
    subjects: Effect.fn(function* (grade: number) {
      const rows = yield* data.paths(db, grade)
      const subjects = new Map<string, typeof Subject.Type>()
      for (const { id, details, levelCount } of rows) {
        const subject = subjects.get(details.subject.id) ?? { ...details.subject, paths: [] }
        subject.paths.push({ id, topic: details.topic?.name ?? null, levelCount })
        subjects.set(subject.id, subject)
      }
      for (const subject of subjects.values()) {
        subject.paths.sort((a, b) => (a.topic ?? "").localeCompare(b.topic ?? ""))
      }
      return { grade, subjects: [...subjects.values()] }
    }),
    path: Effect.fn(function* (grade: number, pathId: string) {
      const rows = yield* data.stops(db, grade, pathId)
      const first = rows[0]
      if (!first) return yield* new PathNotFound()
      const levels = rows.map(({ content: { id, title, art }, position, xp, coins }) => ({
        id,
        title,
        art,
        position,
        xp,
        coins,
      }))
      return { ...first.details, grade, pathId, revision: first.revision, levels }
    }),
  }
})

export class CatalogService extends Context.Service<CatalogService, Effect.Success<typeof make>>()(
  "CatalogService",
) {
  static readonly layer = Layer.effect(this, make)
}
