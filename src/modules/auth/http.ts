import { Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api"
import { Code, Email, RateLimited, Token } from "./schema"
import type { Parent } from "./service"

export const authentication = HttpApiGroup.make("authentication").add(
  HttpApiEndpoint.post("code", "/auth/code", {
    payload: Schema.Struct({ email: Email }),
    success: HttpApiSchema.NoContent,
    error: [HttpApiError.BadRequest, RateLimited, HttpApiError.ServiceUnavailable],
  }).annotate(OpenApi.Summary, "Send an email code to register or sign in"),
  HttpApiEndpoint.post("signIn", "/auth/sign-in", {
    payload: Schema.Struct({ email: Email, code: Code }),
    success: HttpApiSchema.WithHeaders(Token, { "cache-control": Schema.String }),
    error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
  }).annotate(OpenApi.Summary, "Exchange a single-use code for a family session"),
)

export class FamilyAuth extends HttpApiMiddleware.Service<FamilyAuth, { provides: Parent }>()(
  "FamilyAuth",
  {
    security: { bearer: HttpApiSecurity.bearer },
    error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
  },
) {}

export const sessions = HttpApiGroup.make("sessions")
  .add(
    HttpApiEndpoint.get("session", "/auth/session", {
      success: HttpApiSchema.WithHeaders(
        Schema.Struct({ parentId: Schema.String, expiresAt: Schema.String }),
        { "cache-control": Schema.String },
      ),
    }).annotate(OpenApi.Summary, "Check the current family session"),
    HttpApiEndpoint.post("confirmationCode", "/auth/confirmation-code", {
      payload: Schema.Record(Schema.String, Schema.Never),
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.BadRequest, RateLimited, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Send a confirmation code to the signed-in parent"),
    HttpApiEndpoint.post("signOut", "/auth/sign-out", {
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Sign out on this device"),
  )
  .middleware(FamilyAuth)
