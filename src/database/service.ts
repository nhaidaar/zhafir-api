import * as D1 from "@effect/sql-d1/D1Client"
import * as Drizzle from "drizzle-orm/effect-d1"
import { Context, Effect, Layer } from "effect"

const make = Effect.gen(function* () {
  const db = yield* Drizzle.makeWithDefaults({ paramsInErrors: false })
  const binding = db.$client.config.db

  // D1 batches are atomic. Only accept parameterized queries compiled by Drizzle.
  const batch = (queries: ReadonlyArray<{ toSQL(): { sql: string; params: unknown[] } }>) =>
    Effect.tryPromise(() =>
      binding.batch(
        queries.map((query) => {
          const { sql, params } = query.toSQL()
          return binding.prepare(sql).bind(...params)
        }),
      ),
    )

  return { db, binding, batch }
})

export class Database extends Context.Service<Database, Effect.Success<typeof make>>()("Database") {
  static layer(binding: D1Database) {
    return Layer.effect(Database, make).pipe(Layer.provide(D1.layer({ db: binding })), Layer.orDie)
  }
}

export type Db = Effect.Success<typeof make>["db"]
