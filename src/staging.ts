import { env } from "cloudflare:workers"
import { Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api"
import { catalogApi } from "./modules/catalog/http"
import { catalogHandlers } from "./modules/catalog/controller"
import { Database } from "./database/service"

const routes = HttpApiBuilder.layer(catalogApi, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide(catalogHandlers),
  Layer.provide(HttpApiMiddleware.layerProblemDetails()),
  Layer.provide(Database.layer(env.DB)),
  Layer.provide(HttpServer.layerServices),
)
const { handler } = HttpRouter.toWebHandler(routes, { disableLogger: true })

export default {
  fetch: (request) => handler(request),
} satisfies ExportedHandler<Env>
