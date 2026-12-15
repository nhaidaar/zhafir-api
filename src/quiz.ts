import { Effect, Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"

import { FamilyAuth } from "./auth"
import { Grade, Id, Positive } from "./content"
import { Answer, gradeQuiz } from "./grading"
import { childHeaders, loadLevel } from "./level"

const Submission = Schema.Struct({
  attemptId: Id,
  pathId: Id,
  levelId: Id,
  revision: Positive,
  expectedGrade: Grade.annotate({
    description: "The grade saved with the downloaded level. A mismatch cannot award XP.",
  }),
  answers: Schema.NonEmptyArray(Answer).check(Schema.isMaxLength(100)),
})
const Receipt = Schema.Struct({
  attemptId: Id,
  firstCorrect: Schema.Int,
  total: Schema.Int,
  stars: Schema.Int,
  earnedXp: Schema.Int.annotate({
    description: "XP newly awarded for this attempt. Count each receipt once.",
  }),
  levelXp: Schema.Int.annotate({
    description: "The profile’s best XP for the level when this receipt was issued.",
  }),
})

const Conflict = Schema.Struct({
  code: Schema.Literals(["LevelLocked", "AttemptIdReused", "GradeChanged"]),
}).pipe(HttpApiSchema.status(409))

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

export function submitQuiz(db: D1Database, childId: string, body: typeof Submission.Type) {
  return Effect.gen(function* () {
    const level = yield* loadLevel(db, childId, body.pathId, body.levelId, body.revision)
    if (level.grade !== body.expectedGrade)
      return yield* Effect.fail({ code: "GradeChanged" as const })
    const score = gradeQuiz(level, body.answers)
    if (!score) return yield* new HttpApiError.UnprocessableEntity()
    const receipt = yield* Effect.tryPromise({
      try: () => recordAttempt(db, childId, level.grade, body, score),
      catch: () => new HttpApiError.ServiceUnavailable(),
    })
    if (!receipt) return yield* new HttpApiError.NotFound()
    if (receipt.attemptId === null) return yield* Effect.fail({ code: "AttemptIdReused" as const })
    return receipt
  })
}

async function recordAttempt(
  db: D1Database,
  childId: string,
  grade: number,
  body: typeof Submission.Type,
  score: NonNullable<ReturnType<typeof gradeQuiz>>,
) {
  const { firstCorrect, total, stars, targetXp } = score
  const { attemptId, pathId, levelId, revision, answers } = body
  const content = JSON.stringify([
    pathId,
    levelId,
    revision,
    answers.map((a) => [a.questionId, a.input, a.elapsedMs]),
  ])
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content))

  // Read the best XP inside the write so concurrent replays cannot spend the same difference.
  const insert = db
    .prepare(
      `
        INSERT INTO receipts (
          profile_id, attempt_id, grade, path_id, level_id, revision, digest,
          first_correct, total, stars, earned_xp, level_xp
        )
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
               MAX(0, ?11 - best), MAX(best, ?11)
        FROM (
          SELECT COALESCE(MAX(level_xp), 0) AS best FROM receipts
          WHERE profile_id = ?1 AND grade = ?3 AND path_id = ?4 AND level_id = ?5
        ) WHERE EXISTS (SELECT 1 FROM children WHERE id=?1 AND grade=?3)
        ON CONFLICT (profile_id, attempt_id) DO NOTHING
      `,
    )
    .bind(
      childId,
      attemptId,
      grade,
      pathId,
      levelId,
      revision,
      digest,
      firstCorrect,
      total,
      stars,
      targetXp,
    )

  const read = db
    .prepare(
      `
        SELECT attempt_id AS attemptId, first_correct AS firstCorrect, total, stars,
               earned_xp AS earnedXp, level_xp AS levelXp
        FROM children c LEFT JOIN receipts r
          ON r.profile_id=c.id AND r.grade=c.grade AND r.attempt_id=? AND r.digest=?
        WHERE c.id=? AND c.grade=?
      `,
    )
    .bind(attemptId, digest, childId, grade)
  // A missing child produces no row. A reused attempt with different data produces a null join.
  const results = await db.batch<typeof Receipt.Type | { attemptId: null }>([insert, read])
  return results[1]!.results[0]
}
