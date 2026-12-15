import { Effect, Layer } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { api } from "../../http"
import { levelErrors } from "../level/controller"
import { QuizService } from "./service"

export const submissions = HttpApiBuilder.group(
  api,
  "quizzes",
  Effect.fn(function* (handlers) {
    const quiz = yield* QuizService
    return handlers.handle("submit", ({ payload, headers }) =>
      quiz.submit(headers["x-child-id"], payload).pipe(
        Effect.catchTags({
          ...levelErrors,
          GradeChanged: () => Effect.fail({ code: "GradeChanged" as const }),
          AttemptIdReused: () => Effect.fail({ code: "AttemptIdReused" as const }),
          InvalidAnswers: () => Effect.fail(new HttpApiError.UnprocessableEntity()),
          QuizUnavailable: () => Effect.fail(new HttpApiError.ServiceUnavailable()),
        }),
      ),
    )
  }),
).pipe(Layer.provide(QuizService.layer))
