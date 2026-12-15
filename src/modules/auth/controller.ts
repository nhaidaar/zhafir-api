import { Effect, Layer, Redacted } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { api } from "../../http"
import { AuthService, Parent } from "./service"
import { FamilyAuth } from "./http"
import type { AuthUnavailable, InvalidSession, InvalidEmail, TooManyRequests } from "./error"

import { privateResponse } from "../../controller"

function sessionError(error: InvalidSession | AuthUnavailable) {
  return error._tag === "InvalidSession"
    ? new HttpApiError.Unauthorized()
    : new HttpApiError.ServiceUnavailable()
}

function emailError(error: InvalidEmail | TooManyRequests | AuthUnavailable) {
  switch (error._tag) {
    case "InvalidEmail":
      return new HttpApiError.BadRequest()
    case "TooManyRequests":
      return { code: error._tag }
    case "AuthUnavailable":
      return new HttpApiError.ServiceUnavailable()
  }
}

export const familyAuth = Layer.effect(
  FamilyAuth,
  Effect.map(AuthService, (auth) =>
    FamilyAuth.of({
      bearer: (effect, { credential }) =>
        Effect.gen(function* () {
          const parent = yield* auth
            .session(Redacted.value(credential))
            .pipe(Effect.mapError(sessionError))
          return yield* Effect.provideService(effect, Parent, parent)
        }),
    }),
  ),
)

export const login = HttpApiBuilder.group(
  api,
  "authentication",
  Effect.fn(function* (handlers) {
    const auth = yield* AuthService
    return handlers
      .handle("code", ({ payload }) =>
        auth.send(payload.email, "sign-in").pipe(Effect.mapError(emailError)),
      )
      .handle("signIn", ({ payload }) =>
        auth
          .signIn(payload.email, payload.code)
          .pipe(Effect.map(privateResponse), Effect.mapError(sessionError)),
      )
  }),
)

export const devices = HttpApiBuilder.group(
  api,
  "sessions",
  Effect.fn(function* (handlers) {
    const auth = yield* AuthService
    return handlers
      .handle("session", () =>
        Effect.map(Parent, ({ id, expiresAt }) => privateResponse({ parentId: id, expiresAt })),
      )
      .handle("confirmationCode", () =>
        Effect.flatMap(Parent, ({ email }) =>
          auth.send(email, "email-verification").pipe(Effect.mapError(emailError)),
        ),
      )
      .handle("signOut", () =>
        Effect.flatMap(Parent, ({ token }) =>
          auth.signOut(token).pipe(Effect.mapError(sessionError)),
        ),
      )
  }),
)
