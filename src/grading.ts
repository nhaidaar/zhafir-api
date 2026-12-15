import { Schema } from "effect"

import { Id, decimal, integer, type Level } from "./content"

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

type Question = (typeof Level.Type)["quiz"]["questions"][number]

function evaluate(question: Question, input: readonly string[]) {
  const { type, answers } = question
  if (type === "fill_blank") {
    if (question.mode === "tiles") {
      const tiles = answers[0].split("").sort()
      if (
        input.length !== tiles.length ||
        !input.toSorted().every((tile, i) => tile === tiles[i])
      ) {
        return "invalid"
      }
      return input.join("") === answers[0]
    }
    const value = input[0]?.trim().toLowerCase()
    if (input.length !== 1 || !value) return "invalid"
    if (question.mode === "bank" && !question.options?.includes(input[0]!)) return "invalid"
    if (question.mode === "decimal") {
      if (!decimal.test(value)) return "invalid"
      const number = Number(value.replace(",", "."))
      return answers.some((answer) => Number(answer.replace(",", ".")) === number)
    }
    if (question.mode === "number") {
      if (!integer.test(value)) return "invalid"
      return answers.some((answer) => BigInt(value) === BigInt(answer))
    }
    return answers.some((answer) => value === answer.trim().toLowerCase())
  }
  if (new Set(input).size !== input.length) return "invalid"
  if (type === "counting") {
    const items = Array.from({ length: question.items ?? 0 }, (_, i) => String(i + 1))
    if (!input.every((item) => items.includes(item))) return "invalid"
    return input.length === Number(answers[0])
  }
  if (type === "matching" || type === "ordering") {
    if (input.length !== answers.length || !input.every((v) => answers.includes(v))) {
      return "invalid"
    }
    return input.every((value, i) => value === answers[i])
  }
  const options =
    type === "true_false"
      ? ["Benar", "Salah"]
      : type === "image_choice"
        ? Object.keys(question.images ?? {})
        : question.options
  if (!options || (type !== "multiple_choice" && input.length !== 1)) return "invalid"
  if (!input.every((value) => options.includes(value))) return "invalid"
  return input.length === answers.length && input.every((value) => answers.includes(value))
}

export function gradeQuiz(
  { quiz, xp }: Pick<typeof Level.Type, "quiz"> & { xp: number },
  answers: readonly (typeof Answer.Type)[],
) {
  const { questions, count: total = questions.length, seconds, passPercent = 100 } = quiz
  const durationMs = seconds === undefined ? null : seconds * 1000
  let pending = answers.slice(0, total).map((answer) => answer.questionId)
  if (new Set(pending).size !== total) return
  if (quiz.shuffle === false && pending.some((id, i) => id !== questions[i]?.id)) return
  let missed: string[] = []
  let solved = 0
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
    else {
      solved++
      if (i < total && (durationMs === null || elapsed < durationMs)) firstCorrect++
    }

    if (i + 1 >= total && solved * 100 >= passPercent * total) {
      if (i + 1 !== answers.length) return
      break
    }

    // Each correction round repeats just the missed questions in their original order.
    if (!pending.length) {
      pending = missed
      missed = []
    }
  }
  if (solved * 100 < passPercent * total) return
  const accuracy = (firstCorrect * 100) / total
  const stars = accuracy >= 90 ? 3 : accuracy >= 70 ? 2 : 1
  const targetXp = durationMs === null ? xp : Math.floor((xp * firstCorrect) / total)
  return { firstCorrect, total, stars, targetXp }
}
