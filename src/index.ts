import { env } from "cloudflare:workers"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder, HttpApiMiddleware, HttpApiSchema } from "effect/http-api"

import {
  authentication,
  sendCode,
  signIn,
  sessions,
  confirmationCode,
  currentSession,
  signOut,
  familyAuth,
} from "./auth"
import {
  family,
  getFamily,
  getProgress,
  setPin,
  verifyPin,
  createChild,
  editChild,
  withdrawConsent,
  deleteAccount,
} from "./family"
import { downloads, loadLevel } from "./level"
import { quizzes, submitQuiz } from "./quiz"
import { catalogApi, catalogHandlers } from "./catalog-api"

const api = catalogApi
  .add(authentication, sessions, family, downloads, quizzes)
  .middleware(HttpApiMiddleware.ProblemDetails)

const login = HttpApiBuilder.group(api, "authentication", (handlers) =>
  handlers
    .handle("code", ({ payload }) => sendCode(payload.email))
    .handle("signIn", ({ payload }) => signIn(payload.email, payload.code)),
)

const devices = HttpApiBuilder.group(api, "sessions", (handlers) =>
  handlers
    .handle("session", () => currentSession)
    .handle("confirmationCode", () => confirmationCode)
    .handle("signOut", () => signOut),
)

const families = HttpApiBuilder.group(api, "family", (handlers) =>
  handlers
    .handle("family", () => getFamily)
    .handle("progress", ({ params }) => getProgress(params.childId))
    .handle("pin", ({ payload }) => setPin(payload.pin, payload.code))
    .handle("verifyPin", ({ payload }) => verifyPin(payload.pin))
    .handle("createChild", ({ payload }) => createChild(payload))
    .handle("deleteAccount", ({ payload }) => deleteAccount(payload.code))
    .handle("withdrawConsent", ({ params, payload }) =>
      withdrawConsent(params.childId, payload.code),
    )
    .handle("editChild", ({ params, payload }) => editChild(params.childId, payload)),
)

const packages = HttpApiBuilder.group(api, "downloads", (handlers) =>
  handlers.handle("level", ({ params, query, headers }) =>
    Effect.gen(function* () {
      const body = yield* loadLevel(
        env.DB,
        headers["x-child-id"],
        params.pathId,
        params.levelId,
        query.revision,
      )
      return HttpApiSchema.withHeaders({ body, headers: { "cache-control": "private, no-store" } })
    }),
  ),
)

const submissions = HttpApiBuilder.group(api, "quizzes", (handlers) =>
  handlers.handle("submit", ({ payload, headers }) =>
    submitQuiz(env.DB, headers["x-child-id"], payload),
  ),
)

const routes = HttpApiBuilder.layer(api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide([catalogHandlers, login, devices, families, packages, submissions]),
  Layer.provide([familyAuth, HttpApiMiddleware.layerProblemDetails()]),
  Layer.provide(HttpServer.layerServices),
)
const { handler } = HttpRouter.toWebHandler(routes, { disableLogger: true })

export default {
  fetch: (request) => handler(request),
} satisfies ExportedHandler<Env>
