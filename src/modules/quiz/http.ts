import { HttpApiEndpoint, HttpApiError, HttpApiGroup, OpenApi } from "effect/http-api"
import { FamilyAuth } from "../auth/http"
import { Submission, Receipt, Conflict } from "./schema"
import { childHeaders } from "../level/schema"

export const quizzes = HttpApiGroup.make("quizzes")
  .add(
    HttpApiEndpoint.post("submit", "/quiz/submissions", {
      headers: childHeaders,
      payload: Submission,
      success: Receipt,
      error: [
        HttpApiError.NotFound,
        Conflict,
        HttpApiError.UnprocessableEntity,
        HttpApiError.ServiceUnavailable,
      ],
    })
      .annotate(OpenApi.Summary, "Grade a completed quiz")
      .annotate(
        OpenApi.Description,
        "Send answers in play order, including corrections. Reuse the same attemptId and body to retrieve the original receipt. A replay needs a new attemptId and earns only an improvement.",
      ),
  )
  .middleware(FamilyAuth)
