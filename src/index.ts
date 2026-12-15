import { env } from "cloudflare:workers"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"

import { downloads, loadLevel } from "./level"
import { demoAuth, Profile } from "./profile"
import { quizzes, submitQuiz } from "./quiz"
import { catalog, getPath, listSubjects } from "./subjects"

const api = HttpApi.make("Zhafir")
  .add(
    catalog,
    downloads,
    quizzes,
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

const system = HttpApiBuilder.group(api, "system", (handlers) =>
  handlers.handle("health", () => Effect.succeed({ status: "ok" as const })),
)

const subjects = HttpApiBuilder.group(api, "catalog", (handlers) =>
  handlers
    .handle("subjects", ({ query }) => listSubjects(env.DB, Number(query.grade)))
    .handle("path", ({ params, query }) => getPath(env.DB, Number(query.grade), params.pathId)),
)

const packages = HttpApiBuilder.group(api, "downloads", (handlers) =>
  handlers.handle("level", ({ params, query }) =>
    Effect.gen(function* () {
      const profile = yield* Profile
      const body = yield* loadLevel(env.DB, profile, params.pathId, params.levelId, query.revision)
      return HttpApiSchema.withHeaders({ body, headers: { "cache-control": "private, no-store" } })
    }),
  ),
)

const submissions = HttpApiBuilder.group(api, "quizzes", (handlers) =>
  handlers.handle("submit", ({ payload }) => submitQuiz(env.DB, payload)),
)

const routes = HttpApiBuilder.layer(api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide([system, subjects, packages, submissions]),
  Layer.provide([demoAuth, HttpApiMiddleware.layerProblemDetails()]),
  Layer.provide(HttpServer.layerServices),
)
const { handler } = HttpRouter.toWebHandler(routes, { disableLogger: true })

export default {
  fetch: (request) => handler(request),
} satisfies ExportedHandler<Env>
