import { Schema } from "effect"
import { HttpApiSchema } from "effect/http-api"
import { Grade, Id, Positive } from "../curriculum/schema"

export const Answer = Schema.Struct({
  questionId: Id,
  elapsedMs: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
      description: "Elapsed play time in milliseconds, required on each timed answer.",
    }),
  ),
  input: Schema.NonEmptyArray(Schema.String.check(Schema.isBetweenLength(1, 128))).check(
    Schema.isMaxLength(30),
  ),
})

export const Submission = Schema.Struct({
  attemptId: Id,
  pathId: Id,
  levelId: Id,
  revision: Positive,
  completedDay: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
    description: "Calendar days since 1970-01-01 in Asia/Jakarta, saved when the quiz finished.",
  })),
  expectedGrade: Grade.annotate({
    description: "The grade saved with the downloaded level. A mismatch cannot award XP.",
  }),
  answers: Schema.NonEmptyArray(Answer).check(Schema.isMaxLength(100)),
})
export const Receipt = Schema.Struct({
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

export const Conflict = Schema.Struct({
  code: Schema.Literals(["LevelLocked", "AttemptIdReused", "GradeChanged"]),
}).pipe(HttpApiSchema.status(409))
