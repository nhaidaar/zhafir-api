import { Buffer } from "node:buffer"
import { illustrationKey } from "../curriculum/schema"
import { and, eq, max } from "drizzle-orm"
import { Effect } from "effect"
import { children, packages, placements, publications, receipts } from "../../database/schema"
import { Database } from "../../database/service"
import { LevelUnavailable } from "./error"

export const find = Effect.fn(function* (
  parentId: string,
  childId: string,
  pathId: string,
  levelId: string,
  revision?: number,
) {
  const { db } = yield* Database
  const current = revision ?? db.select({ revision: max(publications.revision) }).from(publications)
  const [row] = yield* db
    .select({
      grade: placements.grade,
      revision: placements.revision,
      position: placements.position,
      xp: placements.xp,
      coins: placements.coins,
      content: packages.content,
    })
    .from(placements)
    .innerJoin(
      packages,
      and(eq(placements.revision, packages.revision), eq(placements.levelId, packages.levelId)),
    )
    .innerJoin(children, eq(children.grade, placements.grade))
    .where(
      and(
        eq(children.id, childId),
        eq(children.parentId, parentId),
        eq(placements.pathId, pathId),
        eq(placements.levelId, levelId),
        eq(placements.revision, current),
      ),
    )
    .pipe(Effect.mapError(() => new LevelUnavailable()))
  return row
})

export const completed = Effect.fn(function* (
  childId: string,
  pathId: string,
  grade: number,
  revision: number,
  position: number,
) {
  const { db } = yield* Database
  const rows = yield* db
    .select({ id: receipts.attemptId })
    .from(placements)
    .innerJoin(
      receipts,
      and(
        eq(placements.grade, receipts.grade),
        eq(placements.pathId, receipts.pathId),
        eq(placements.levelId, receipts.levelId),
      ),
    )
    .where(
      and(
        eq(receipts.profileId, childId),
        eq(placements.pathId, pathId),
        eq(placements.grade, grade),
        eq(placements.revision, revision),
        eq(placements.position, position),
      ),
    )
    .limit(1)
    .pipe(Effect.mapError(() => new LevelUnavailable()))
  return rows.length > 0
})

// Resolve media only for authorized downloads. Quiz retries never depend on R2.
export function downloadArtwork<T extends { lesson: { artwork: readonly string[] } }>(
  media: R2Bucket,
  level: T,
) {
  return Effect.tryPromise({
    try: async () => {
      const artwork = await Promise.all(
        level.lesson.artwork.map(async (key) => {
          if (!illustrationKey.test(key)) return key
          const object = await media.get(key)
          if (!object || object.size > 256 * 1024) throw new LevelUnavailable()
          const bytes = await object.arrayBuffer()
          const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex")
          if (key !== "illustrations/" + digest) throw new LevelUnavailable()
          return "data:image/png;base64," + Buffer.from(bytes).toString("base64")
        }),
      )
      return { ...level, lesson: { ...level.lesson, artwork } }
    },
    catch: () => new LevelUnavailable(),
  })
}
