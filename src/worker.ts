import { Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api"
import { configuration } from "./config"
import { Database } from "./database/service"
import { api } from "./http"
import { devices, familyAuth, login } from "./modules/auth/controller"
import { AuthService } from "./modules/auth/service"
import { catalogHandlers } from "./modules/catalog/controller"
import { families } from "./modules/family/controller"
import { downloads } from "./modules/level/controller"
import { submissions } from "./modules/quiz/controller"

export function createWorker(bindings: { DB: D1Database; MEDIA: R2Bucket }) {
  const routes = HttpApiBuilder.layer(api, { openapiPath: "/openapi.json" }).pipe(
    Layer.provide([
      catalogHandlers,
      login,
      devices,
      families,
      downloads(bindings.MEDIA),
      submissions,
    ]),
    Layer.provide([familyAuth, HttpApiMiddleware.layerProblemDetails()]),
    Layer.provide(AuthService.layer),
    Layer.provide(configuration(bindings)),
    Layer.provideMerge(Database.layer(bindings.DB)),
    Layer.provide(HttpServer.layerServices),
  )
  const { handler } = HttpRouter.toWebHandler(routes, { disableLogger: true })

  return {
    fetch: (request) => handler(request),
  } satisfies ExportedHandler<Env>
}
