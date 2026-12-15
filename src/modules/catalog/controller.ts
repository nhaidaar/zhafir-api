import { Effect, Layer } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { catalogApi } from "./http"
import { CatalogService } from "./service"

const system = HttpApiBuilder.group(catalogApi, "system", (handlers) =>
  handlers.handle("health", () => Effect.succeed({ status: "ok" as const })),
)

const subjects = HttpApiBuilder.group(
  catalogApi,
  "catalog",
  Effect.fn(function* (handlers) {
    const service = yield* CatalogService
    return handlers
      .handle("subjects", ({ query }) =>
        service
          .subjects(Number(query.grade))
          .pipe(Effect.mapError(() => new HttpApiError.ServiceUnavailable())),
      )
      .handle("path", ({ params, query }) =>
        service
          .path(Number(query.grade), params.pathId)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "PathNotFound"
                ? new HttpApiError.NotFound()
                : new HttpApiError.ServiceUnavailable(),
            ),
          ),
      )
  }),
)

export const catalogHandlers = Layer.mergeAll(system, subjects).pipe(
  Layer.provide(CatalogService.layer),
)
