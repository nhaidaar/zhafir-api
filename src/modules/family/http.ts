import { Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"
import { FamilyAuth } from "../auth/http"
import { Purchase, Rewards, Pin, NewChild, Changes, Details, CompletedLevel, QuizSummary, Confirmation } from "./schema"
import { Id } from "../curriculum/schema"
import { RateLimited, Code } from "../auth/schema"

const gateErrors = [HttpApiError.Forbidden, RateLimited, HttpApiError.ServiceUnavailable] as const

export const family = HttpApiGroup.make("family")
  .add(
    HttpApiEndpoint.get("family", "/family", {
      success: HttpApiSchema.WithHeaders(Details, { "cache-control": Schema.String }),
      error: HttpApiError.ServiceUnavailable,
    }).annotate(OpenApi.Summary, "List siblings and their lifetime XP"),
    HttpApiEndpoint.get("progress", "/family/children/:childId/progress", {
      params: { childId: Id },
      success: HttpApiSchema.WithHeaders(Schema.Struct({ levels: Schema.Array(CompletedLevel) }), {
        "cache-control": Schema.String,
      }),
      error: [HttpApiError.NotFound, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Restore all completed levels, including zero-XP completions"),
    HttpApiEndpoint.get("rewards", "/family/children/:childId/rewards", {
      params: { childId: Id },
      success: HttpApiSchema.WithHeaders(Rewards, { "cache-control": Schema.String }),
      error: [HttpApiError.NotFound, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Restore confirmed rewards across all grades"),
    HttpApiEndpoint.post("purchase", "/family/children/:childId/purchases", {
      params: { childId: Id },
      payload: Purchase,
      success: HttpApiSchema.WithHeaders(Rewards, { "cache-control": Schema.String }),
      error: [HttpApiError.NotFound, HttpApiError.Conflict, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Buy a companion accessory once at the displayed price"),
    HttpApiEndpoint.get("history", "/family/children/:childId/history", {
      params: { childId: Id },
      success: HttpApiSchema.WithHeaders(Schema.Struct({ attempts: Schema.Array(QuizSummary) }), {
        "cache-control": Schema.String,
      }),
      error: [HttpApiError.NotFound, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "List confirmed quiz results for one child across all grades"),
    HttpApiEndpoint.post("pin", "/family/pin", {
      payload: Schema.Struct({ pin: Pin, code: Schema.optionalKey(Code) }),
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(
      OpenApi.Summary,
      "Set the initial PIN within five minutes of sign-in or supply an email confirmation code",
    ),
    HttpApiEndpoint.post("verifyPin", "/family/pin/verify", {
      payload: Schema.Struct({ pin: Pin }),
      success: HttpApiSchema.NoContent,
      error: gateErrors,
    }).annotate(OpenApi.Summary, "Verify the parent PIN for one visit to family settings"),
    HttpApiEndpoint.post("createChild", "/family/children", {
      payload: NewChild,
      success: Schema.Struct({ id: Id }).pipe(HttpApiSchema.status(201)),
      error: gateErrors,
    }).annotate(OpenApi.Summary, "Give parental consent and create a child profile"),
    HttpApiEndpoint.patch("editChild", "/family/children/:childId", {
      params: { childId: Id },
      payload: Changes,
      success: HttpApiSchema.NoContent,
      error: [...gateErrors, HttpApiError.NotFound],
    }).annotate(OpenApi.Summary, "Edit a child profile without resetting progress"),
    HttpApiEndpoint.post("withdrawConsent", "/family/children/:childId/withdraw-consent", {
      params: { childId: Id },
      payload: Confirmation,
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.NotFound, HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Withdraw consent and delete a child’s profile and progress"),
    HttpApiEndpoint.post("deleteAccount", "/family/delete", {
      payload: Confirmation,
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Permanently delete this family and revoke every session"),
  )
  .middleware(FamilyAuth)
