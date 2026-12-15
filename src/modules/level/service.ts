import { Context, Effect, Layer } from "effect"
import { Parent } from "../auth/service"
import * as data from "./data"
import { LevelLocked, LevelNotFound } from "./error"

const load = Effect.fn(function* (
  childId: string,
  pathId: string,
  levelId: string,
  revision?: number,
) {
  const parent = yield* Parent
  const row = yield* data.find(parent.id, childId, pathId, levelId, revision)
  if (!row) return yield* new LevelNotFound()
  const { content, ...placement } = row
  if (
    row.position > 1 &&
    !(yield* data.completed(childId, pathId, row.grade, row.revision, row.position - 1))
  ) {
    return yield* new LevelLocked()
  }
  return { schemaVersion: 1 as const, pathId, ...placement, ...content }
})

export class LevelService extends Context.Service<LevelService, { load: typeof load }>()(
  "LevelService",
) {
  static readonly layer = Layer.succeed(this, { load })
}
