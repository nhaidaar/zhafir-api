import { createHash } from "node:crypto"
import { Context, Effect, Layer } from "effect"
import { LevelNotFound } from "../level/error"
import { LevelService } from "../level/service"
import * as data from "./data"
import { AttemptIdReused, GradeChanged, InvalidAnswers, QuizUnavailable } from "./error"
import { gradeQuiz } from "./grading"
import type { Submission } from "./schema"

const make = Effect.gen(function* () {
  const levels = yield* LevelService
  return {
    submit: Effect.fn(function* (profileId: string, body: typeof Submission.Type) {
      const { pathId, levelId, revision, answers, attemptId } = body
      const level = yield* levels.load(profileId, pathId, levelId, revision)
      if (level.grade !== body.expectedGrade) return yield* new GradeChanged()
      const score = gradeQuiz(level, answers)
      if (!score) return yield* new InvalidAnswers()
      const content = JSON.stringify([
        pathId,
        levelId,
        revision,
        answers.map((a) => [a.questionId, a.input, a.elapsedMs]),
        ...(body.completedDay === undefined ? [] : [body.completedDay]),
      ])
      const today = Math.floor((Date.now() + 7 * 3600000) / 86400000)
      const digest = createHash("sha256").update(content).digest()
      const { targetXp, ...result } = score
      const attempt = {
        profileId,
        attemptId,
        pathId,
        levelId,
        revision,
        grade: level.grade,
        digest,
        completedDay: body.completedDay !== undefined && body.completedDay <= today
          ? body.completedDay : null,
        ...result,
      }
      for (let retry = 0; retry < 5; retry++) {
        const previous = yield* data.best(attempt)
        const row = yield* data.record(attempt, previous, Math.max(0, targetXp - previous), level.coins)
        if (!row) return yield* new LevelNotFound()
        if (!row.receipt) continue
        if (row.receipt.grade !== level.grade || !digest.equals(Buffer.from(row.receipt.digest))) {
          return yield* new AttemptIdReused()
        }
        const { firstCorrect, total, stars, earnedXp, levelXp } = row.receipt
        return { attemptId, firstCorrect, total, stars, earnedXp, levelXp }
      }
      return yield* new QuizUnavailable()
    }),
  }
})

export class QuizService extends Context.Service<QuizService, Effect.Success<typeof make>>()(
  "QuizService",
) {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(LevelService.layer))
}
