import { Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api"
import { catalogApi, catalogHandlers } from "./catalog-api"

const routes = HttpApiBuilder.layer(catalogApi, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide(catalogHandlers),
  Layer.provide(HttpApiMiddleware.layerProblemDetails()),
  Layer.provide(HttpServer.layerServices),
)
const { handler } = HttpRouter.toWebHandler(routes, { disableLogger: true })

export default {
  fetch: (request) => handler(request),
} satisfies ExportedHandler<Env>
