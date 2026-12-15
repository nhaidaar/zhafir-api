import { Schema } from "effect"

export const Id = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,64}$/u))
export const Answer = Schema.Struct({
  questionId: Id,
  elapsedMs: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
      description: "Elapsed play time in milliseconds, required on each timed answer.",
    }),
  ),
  input: Schema.NonEmptyArray(Schema.String.check(Schema.isBetweenLength(1, 128))).check(
    Schema.isMaxLength(16),
  ),
})

const integer = /^[+-]?\d+$/u
const keys = { id: Id, answers: Schema.NonEmptyArray(Schema.String) }
const Question = Schema.Union([
  Schema.Struct({
    ...keys,
    kind: Schema.Literals(["choice", "multiple"]),
    options: Schema.NonEmptyArray(Schema.String),
  }),
  Schema.Struct({ ...keys, kind: Schema.Literal("matching") }),
  Schema.Struct({ ...keys, kind: Schema.Literal("text") }),
  Schema.Struct({
    id: Id,
    kind: Schema.Literal("number"),
    answers: Schema.NonEmptyArray(Schema.String.check(Schema.isPattern(integer))),
  }),
])
export const decodeQuestions = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.NonEmptyArray(Question)),
)

function evaluate(question: typeof Question.Type, input: readonly string[]) {
  const { kind, answers } = question
  if (kind === "text" || kind === "number") {
    const value = input[0]?.trim().toLowerCase()
    if (input.length !== 1 || !value) return "invalid"
    if (kind === "text") return answers.some((answer) => value === answer.trim().toLowerCase())
    if (!integer.test(value)) return "invalid"
    return answers.some((answer) => BigInt(value) === BigInt(answer))
  }
  if (new Set(input).size !== input.length) return "invalid"
  if (kind === "matching") {
    if (input.length !== answers.length || !input.every((v) => answers.includes(v))) {
      return "invalid"
    }
    return input.every((value, i) => value === answers[i])
  }
  if (kind === "choice" && input.length !== 1) return "invalid"
  if (!input.every((value) => question.options.includes(value))) return "invalid"
  return input.length === answers.length && input.every((value) => answers.includes(value))
}

export function gradeQuiz(
  quiz: {
    questions: readonly (typeof Question.Type)[]
    total: number
    xp: number
    durationMs: number | null
  },
  answers: readonly (typeof Answer.Type)[],
) {
  const { total, xp, questions, durationMs } = quiz
  let pending = answers.slice(0, total).map((answer) => answer.questionId)
  if (new Set(pending).size !== total) return
  let missed: string[] = []
  let firstCorrect = 0
  let elapsed = 0
  for (const [i, answer] of answers.entries()) {
    if (durationMs !== null) {
      if (answer.elapsedMs === undefined || answer.elapsedMs < elapsed) return
      elapsed = answer.elapsedMs
    }
    if (pending.shift() !== answer.questionId) return
    const question = questions.find((q) => q.id === answer.questionId)
    if (!question) return
    const correct = evaluate(question, answer.input)
    if (correct === "invalid") return
    if (!correct) missed.push(question.id)
    else if (i < total && (durationMs === null || elapsed < durationMs)) firstCorrect++

    // Each correction round repeats just the missed questions in their original order.
    if (!pending.length) {
      pending = missed
      missed = []
    }
  }
  if (pending.length) return
  const accuracy = (firstCorrect * 100) / total
  const stars = accuracy >= 90 ? 3 : accuracy >= 70 ? 2 : 1
  const targetXp = durationMs === null ? xp : Math.floor((xp * firstCorrect) / total)
  return { firstCorrect, total, stars, targetXp }
}
