import { Effect, Layer } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { api } from "../../http"
import { privateResponse } from "../../controller"
import { FamilyService } from "./service"

const unavailable = () => new HttpApiError.ServiceUnavailable()
const missing = () => Effect.fail(new HttpApiError.NotFound())
const denied = () => Effect.fail(new HttpApiError.Forbidden())
const gate = {
  AuthUnavailable: () => Effect.fail(unavailable()),
  FamilyUnavailable: () => Effect.fail(unavailable()),
  PinRejected: denied,
}
const limited = () => Effect.fail({ code: "TooManyRequests" as const })
const confirmation = {
  AuthUnavailable: gate.AuthUnavailable,
  FamilyUnavailable: gate.FamilyUnavailable,
  ConfirmationRejected: denied,
}

export const families = HttpApiBuilder.group(
  api,
  "family",
  Effect.fn(function* (handlers) {
    const service = yield* FamilyService
    return handlers
      .handle("family", () =>
        service.family.pipe(Effect.map(privateResponse), Effect.mapError(unavailable)),
      )
      .handle("progress", ({ params }) =>
        service
          .progress(params.childId)
          .pipe(
            Effect.map(privateResponse),
            Effect.catchTags({ ChildNotFound: missing, FamilyUnavailable: gate.FamilyUnavailable }),
          ),
      )
      .handle("rewards", ({ params }) =>
        service.rewards(params.childId).pipe(
          Effect.map(privateResponse),
          Effect.catchTags({ ChildNotFound: missing, FamilyUnavailable: gate.FamilyUnavailable }),
        ),
      )
      .handle("purchase", ({ params, payload }) =>
        service.purchase(params.childId, payload).pipe(
          Effect.map(privateResponse),
          Effect.catchTags({
            ChildNotFound: missing,
            FamilyUnavailable: gate.FamilyUnavailable,
            PurchaseConflict: () => Effect.fail(new HttpApiError.Conflict()),
          }),
        ),
      )
      .handle("history", ({ params }) =>
        service
          .history(params.childId)
          .pipe(
            Effect.map(privateResponse),
            Effect.catchTags({ ChildNotFound: missing, FamilyUnavailable: gate.FamilyUnavailable }),
          ),
      )
      .handle("pin", ({ payload }) =>
        service
          .setPin(payload.pin, payload.code)
          .pipe(Effect.catchTags({ ...gate, ConfirmationRejected: denied })),
      )
      .handle("verifyPin", ({ payload }) =>
        service
          .verifyPin(payload.pin)
          .pipe(Effect.catchTags({ ...gate, TooManyRequests: limited })),
      )
      .handle("createChild", ({ payload }) =>
        service.create(payload).pipe(Effect.catchTags({ ...gate, TooManyRequests: limited })),
      )
      .handle("deleteAccount", ({ payload }) =>
        service.deleteAccount(payload.code).pipe(Effect.catchTags(confirmation)),
      )
      .handle("withdrawConsent", ({ params, payload }) =>
        service
          .withdraw(params.childId, payload.code)
          .pipe(Effect.catchTags({ ...confirmation, ChildNotFound: missing })),
      )
      .handle("editChild", ({ params, payload }) =>
        service
          .edit(params.childId, payload)
          .pipe(Effect.catchTags({ ...gate, TooManyRequests: limited, ChildNotFound: missing })),
      )
  }),
).pipe(Layer.provide(FamilyService.layer))
