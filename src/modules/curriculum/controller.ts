import { Effect } from "effect"
import { Database } from "../../database/service"
import type { Catalog } from "./schema"
import * as service from "./service"

export function publish(
  binding: D1Database,
  catalog: Catalog,
  action: "publish" | "seed" = "publish",
) {
  return Effect.runPromise(
    service.publish(catalog, action).pipe(Effect.provide(Database.layer(binding))),
  )
}
