import { applyD1Migrations, reset, type D1Migration } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { beforeEach, inject } from "vitest"

import sample from "../content/catalog.json"
import { readCatalog } from "../src/modules/curriculum/service"
import { publish } from "../src/modules/curriculum/controller"

declare module "vitest" {
  interface ProvidedContext {
    migrations: D1Migration[]
  }
}

const catalog = readCatalog({ ...sample, revision: 1 })
beforeEach(async () => {
  await reset()
  await applyD1Migrations(env.DB, inject("migrations"))
  await publish(env.DB, catalog)
})
