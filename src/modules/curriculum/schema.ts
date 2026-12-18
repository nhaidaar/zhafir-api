import { Schema } from "effect"

export const Id = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,64}$/u))
export const Grade = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 }))
export const Coins = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
export const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Text = Schema.String.check(Schema.isPattern(/\S/u))
const Art = Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/u))
export const BundledIllustration = Schema.String.check(
  Schema.isPattern(/^(subjects|objects|levels)\/[a-z0-9-]+$/u),
)
export const illustrationKey = /^illustrations\/[0-9a-f]{64}$/u
const Illustration = Schema.Union([
  BundledIllustration,
  Schema.String.check(Schema.isPattern(illustrationKey)),
])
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
  levels: Schema.NonEmptyArray(Schema.Struct({ id: Id, xp: Positive, coins: Coins })),
})
const Catalog = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Positive,
  subjects: Schema.NonEmptyArray(Subject),
  paths: Schema.NonEmptyArray(Path),
  levels: Schema.NonEmptyArray(Level),
})
export const decodeCatalog = Schema.decodeUnknownSync(Catalog, { onExcessProperty: "error" })

export type Catalog = typeof Catalog.Type

export const integer = /^[+-]?\d+$/u
export const decimal = /^-?\d+(?:[.,]\d+)?$/u
