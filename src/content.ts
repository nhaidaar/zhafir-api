import { Schema } from "effect"

export const Id = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,64}$/u))
export const Grade = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 }))
export const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Text = Schema.String.check(Schema.isPattern(/\S/u))
const Art = Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/u))
const Illustration = Schema.String.check(
  Schema.isPattern(/^(subjects|objects|levels)\/[a-z0-9-]+$/u),
)
const Label = Text.check(Schema.isMaxLength(128))
const options = Schema.NonEmptyArray(Label).check(Schema.isMaxLength(30))
const picture = Schema.String.check(Schema.isPattern(/^(subjects|objects)\/[a-z0-9-]+$/u))

const practice = {
  prompt: Text,
  choices: options.check(Schema.isMinLength(2)),
  correctIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  explanation: Text,
  hint: Schema.optionalKey(Text),
  groups: Schema.optionalKey(Positive),
}

const Lesson = Schema.Struct({
  material: Text,
  example: Text,
  artwork: Schema.NonEmptyArray(Illustration),
  scene: Schema.optionalKey(Schema.Literals(["shareOranges", "village", "quarters", "rotation"])),
  perGroup: Schema.optionalKey(Positive),
  pattern: Schema.optionalKey(Schema.NonEmptyArray(Positive)),
  ...practice,
  followUps: Schema.optionalKey(Schema.Array(Schema.Struct(practice))),
})

const Question = Schema.Struct({
  id: Id,
  type: Schema.Literals([
    "single_choice",
    "multiple_choice",
    "true_false",
    "image_choice",
    "matching",
    "ordering",
    "counting",
    "fill_blank",
  ]),
  prompt: Text,
  answers: options,
  hint: Text,
  explanation: Text,
  options: Schema.optionalKey(options),
  mode: Schema.optionalKey(Schema.Literals(["text", "number", "decimal", "bank", "tiles"])),
  items: Schema.optionalKey(Positive.check(Schema.isLessThanOrEqualTo(30))),
  stems: Schema.optionalKey(options),
  images: Schema.optionalKey(Schema.Record(Label, picture)),
})

const Quiz = Schema.Struct({
  questions: Schema.NonEmptyArray(Question),
  seconds: Schema.optionalKey(Positive),
  count: Schema.optionalKey(Positive),
  passPercent: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
  shuffle: Schema.optionalKey(Schema.Boolean),
  shuffleChoices: Schema.optionalKey(Schema.Boolean),
  hints: Schema.optionalKey(Schema.Boolean),
})

export const Level = Schema.Struct({ id: Id, title: Text, art: Art, lesson: Lesson, quiz: Quiz })
export const Subject = Schema.Struct({ id: Id, name: Text, art: Art })
export const Topic = Schema.Struct({ name: Text, description: Text, left: Art, right: Art })
const Path = Schema.Struct({
  id: Id,
  grades: Schema.NonEmptyArray(Grade),
  subjectId: Id,
  phase: Schema.Literals(["A", "B", "C"]),
  element: Text,
  objective: Text,
  topic: Schema.optionalKey(Topic),
  levels: Schema.NonEmptyArray(Schema.Struct({ id: Id, xp: Positive })),
})
const Catalog = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Positive,
  subjects: Schema.NonEmptyArray(Subject),
  paths: Schema.NonEmptyArray(Path),
  levels: Schema.NonEmptyArray(Level),
})
const decodeCatalog = Schema.decodeUnknownSync(Catalog, { onExcessProperty: "error" })

export type Catalog = typeof Catalog.Type

function unique(values: readonly string[], label: string) {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) throw new Error(label + " repeats " + value)
    seen.add(value)
  }
  return seen
}

export function readCatalog(input: unknown) {
  const catalog = decodeCatalog(input)
  const subjects = unique(
    catalog.subjects.map((s) => s.id),
    "subjects",
  )
  const levels = unique(
    catalog.levels.map((l) => l.id),
    "levels",
  )
  const used = new Set<string>()
  const paths: string[] = []
  for (const path of catalog.paths) {
    if (!subjects.has(path.subjectId))
      throw new Error(path.id + ": unknown subject " + path.subjectId)
    for (const grade of path.grades) {
      if (path.phase !== "ABC"[Math.floor((grade - 1) / 2)])
        throw new Error(path.id + ": wrong phase for grade " + grade)
      paths.push(grade + "/" + path.id)
    }
    unique(
      path.levels.map((l) => l.id),
      path.id,
    )
    for (const { id } of path.levels) {
      if (!levels.has(id)) throw new Error(path.id + ": missing level " + id)
      used.add(id)
    }
  }
  unique(paths, "grade paths")
  for (const level of catalog.levels) {
    if (!used.has(level.id)) throw new Error(level.id + ": missing from all paths")
    const { lesson, quiz } = level
    const count = quiz.count ?? quiz.questions.length
    if (count > quiz.questions.length || count > 100)
      throw new Error(level.id + ": invalid quiz count")
    unique(
      quiz.questions.map((q) => q.id),
      level.id + " quiz",
    )
    for (const question of quiz.questions) validateQuestion(level.id, question)
    for (const [i, step] of [lesson, ...(lesson.followUps ?? [])].entries()) {
      const label = level.id + " practice " + (i + 1)
      unique(step.choices, label)
      if (step.correctIndex >= step.choices.length)
        throw new Error(label + ": correctIndex outside choices")
      if (step.groups && !lesson.perGroup) throw new Error(label + ": missing perGroup")
    }
  }
  return catalog
}

export const integer = /^[+-]?\d+$/u
export const decimal = /^-?\d+(?:[.,]\d+)?$/u

function validateQuestion(level: string, q: typeof Question.Type) {
  const {
    type,
    answers,
    options = [] as readonly string[],
    images = {},
    stems = [],
    mode,
    items,
  } = q
  const label = level + " question " + q.id
  unique(answers, label)
  unique(options, label)
  unique(stems, label)
  const validChoices = (choices: readonly string[]) =>
    choices.length >= 2 &&
    answers.every((a) => choices.includes(a)) &&
    (type === "multiple_choice" || answers.length === 1)
  function valid() {
    if (mode !== undefined && type !== "fill_blank") return false
    if (q.items !== undefined && type !== "counting") return false
    if (q.images !== undefined && type !== "counting" && type !== "image_choice") return false
    if (q.stems !== undefined && type !== "matching") return false
    if (
      q.options !== undefined &&
      !(type === "single_choice" || type === "multiple_choice" || mode === "bank")
    )
      return false
    switch (type) {
      case "single_choice":
      case "multiple_choice":
        return validChoices(options)
      case "image_choice":
        return validChoices(Object.keys(images))
      case "true_false":
        return validChoices(["Benar", "Salah"])
      case "matching":
        return stems.length >= 2 && stems.length === answers.length
      case "ordering":
        return answers.length >= 2
      case "counting":
        return (
          items &&
          images.item &&
          answers.length === 1 &&
          Array.from({ length: items }, (_, i) => String(i + 1)).includes(answers[0])
        )
      case "fill_blank":
        switch (mode) {
          case "bank":
            return options.length >= 2 && answers.every((a) => options.includes(a))
          case "tiles":
            return (
              answers.length === 1 &&
              answers[0].length <= 30 &&
              new Set(answers[0]).size > 1 &&
              !/\s/u.test(answers[0])
            )
          case "number":
            return answers.every((a) => integer.test(a))
          case "decimal":
            return answers.every((a) => decimal.test(a))
          default:
            return true
        }
    }
  }
  if (!valid()) throw new Error(label + ": invalid " + type + " options or answers")
}
