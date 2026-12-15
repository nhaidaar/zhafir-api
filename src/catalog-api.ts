import { env } from "cloudflare:workers"
import { Effect, Layer, Schema } from "effect"
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  OpenApi,
} from "effect/http-api"

import { catalog, getPath, listSubjects } from "./subjects"

export const catalogApi = HttpApi.make("Zhafir")
  .add(
    catalog,
    HttpApiGroup.make("system").add(
      HttpApiEndpoint.get("health", "/health", {
        success: Schema.Struct({ status: Schema.Literal("ok") }),
      }).annotate(OpenApi.Summary, "Check Worker liveness"),
    ),
  )
  .annotate(HttpApi.PayloadParseOptions, { onExcessProperty: "error" })
  .annotate(OpenApi.Title, "Zhafir")
  .annotate(OpenApi.Version, "0.1.0")
  .middleware(HttpApiMiddleware.ProblemDetails)

const system = HttpApiBuilder.group(catalogApi, "system", (handlers) =>
  handlers.handle("health", () => Effect.succeed({ status: "ok" as const })),
)

const subjects = HttpApiBuilder.group(catalogApi, "catalog", (handlers) =>
  handlers
    .handle("subjects", ({ query }) => listSubjects(env.DB, Number(query.grade)))
    .handle("path", ({ params, query }) => getPath(env.DB, Number(query.grade), params.pathId)),
)

export const catalogHandlers = Layer.mergeAll(system, subjects)
