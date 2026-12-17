import { and, count, eq, max } from "drizzle-orm"
import { Effect } from "effect"
import { maps, packages, placements, publications } from "../../database/schema"
import type { Db } from "../../database/service"
import { CatalogUnavailable } from "./error"

const latest = (db: Db) => db.select({ revision: max(publications.revision) }).from(publications)
const onMap = and(
  eq(maps.revision, placements.revision),
  eq(maps.grade, placements.grade),
  eq(maps.pathId, placements.pathId),
)

export function paths(db: Db, grade: number) {
  return db
    .select({ id: maps.pathId, details: maps.details, levelCount: count() })
    .from(maps)
    .innerJoin(placements, onMap)
    .where(and(eq(maps.grade, grade), eq(maps.revision, latest(db))))
    .groupBy(maps.pathId)
    .orderBy(maps.subjectOrder, maps.pathId)
    .pipe(Effect.mapError(() => new CatalogUnavailable()))
}

export function stops(db: Db, grade: number, id: string) {
  return db
    .select({
      revision: maps.revision,
      details: maps.details,
      position: placements.position,
      xp: placements.xp,
      coins: placements.coins,
      content: packages.content,
    })
    .from(maps)
    .innerJoin(placements, onMap)
    .innerJoin(
      packages,
      and(eq(packages.revision, maps.revision), eq(packages.levelId, placements.levelId)),
    )
    .where(and(eq(maps.grade, grade), eq(maps.pathId, id), eq(maps.revision, latest(db))))
    .orderBy(placements.position)
    .pipe(Effect.mapError(() => new CatalogUnavailable()))
}
