import { sql, desc, getTableColumns, type InferInsertModel } from "drizzle-orm"
import { SQLiteDialect, type SQLiteTable } from "drizzle-orm/sqlite-core"
import { Effect } from "effect"
import { attempts, maps, packages, placements, publications, receipts } from "../../database/schema"
import { Database } from "../../database/service"
import { PublicationUnavailable } from "./error"
import type { Catalog } from "./schema"

const dialect = new SQLiteDialect()

// Compile the same inserts for D1's parameterized batch and Alchemy's offline import.
function row<T extends SQLiteTable>(table: T, values: InferInsertModel<T>) {
  const statement = dialect.buildInsertQuery({ table, values: [values] })
  return {
    toSQL: () => dialect.sqlToQuery(statement),
    inline: () => dialect.sqlToQuery(statement.inlineParams()).sql,
  }
}

export function inserts(catalog: Catalog, digest: string) {
  const { revision, subjects, paths, levels } = catalog
  const writes = [row(publications, { revision, digest })]
  for (const level of levels) {
    writes.push(row(packages, { revision, levelId: level.id, content: level }))
  }
  for (const { id, subjectId, grades, levels: stops, ...metadata } of paths) {
    const subjectOrder = subjects.findIndex((s) => s.id === subjectId)
    const details = { ...metadata, subject: subjects[subjectOrder]!, topic: metadata.topic ?? null }
    for (const grade of grades) {
      const map = { revision, grade, pathId: id }
      writes.push(row(maps, { ...map, subjectOrder, details }))
      for (const [i, stop] of stops.entries()) {
        writes.push(row(placements, { ...map, levelId: stop.id, position: i + 1, xp: stop.xp, coins: stop.coins }))
      }
    }
  }
  return writes
}

export const latest = Effect.gen(function* () {
  const { db } = yield* Database
  const rows = yield* db.select().from(publications).orderBy(desc(publications.revision)).limit(1)
  return rows[0]
}).pipe(Effect.mapError(() => new PublicationUnavailable()))

export const save = Effect.fn(function* (catalog: Catalog, digest: string, first: boolean) {
  const { db, batch } = yield* Database
  const writes = inserts(catalog, digest)
  const legacy = db.insert(receipts).select(db.select({
    ...getTableColumns(attempts),
    completedDay: sql`null`.as("completedDay"),
    earnedCoins: sql`case when row_number() over (
      partition by profile_id, grade, path_id, level_id order by rowid
    ) = 1 then 10 else 0 end`.as("earnedCoins"),
  }).from(attempts))
  yield* batch(first ? [...writes, legacy] : writes).pipe(
    Effect.mapError(() => new PublicationUnavailable()),
  )
})
