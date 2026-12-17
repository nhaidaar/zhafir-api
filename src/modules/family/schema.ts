import { Schema } from "effect"
import { Coins, Grade, Id } from "../curriculum/schema"
import { Code } from "../auth/schema"

export const Pin = Schema.String.check(Schema.isPattern(/^[0-9]{6}$/u))
const graphemes = new Intl.Segmenter("id")
export const Name = Schema.Trim.check(
  Schema.isPattern(/^\p{L}[\p{L}\p{M} ]*$/u),
  Schema.makeFilter((name: string) => Array.from(graphemes.segment(name)).length <= 12),
)
export const Avatar = Schema.Literals(["bird", "orange", "sprout", "earth"])
export const Companion = Schema.Literals(["rubi", "bilu", "luna"])
export const NewChild = Schema.Struct({
  pin: Pin,
  consent: Schema.Literal(true),
  name: Name,
  grade: Grade,
  avatar: Avatar,
  companion: Schema.optionalKey(Companion),
})
export const Changes = Schema.Struct({
  pin: Pin,
  name: Schema.optionalKey(Name),
  grade: Schema.optionalKey(Grade),
  avatar: Schema.optionalKey(Avatar),
  companion: Schema.optionalKey(Companion),
}).check(Schema.makeFilter((value) => Object.keys(value).length > 1))
export const Child = Schema.Struct({
  id: Id,
  name: Name,
  grade: Grade,
  avatar: Avatar,
  companion: Companion,
  consentedAt: Schema.String,
  xp: Schema.Int,
})
export const Details = Schema.Struct({ pinSet: Schema.Boolean, children: Schema.Array(Child) })
export const CompletedLevel = Schema.Struct({
  grade: Grade,
  pathId: Id,
  levelId: Id,
  bestXp: Schema.Int,
  bestStars: Schema.Int,
})
export const QuizSummary = Schema.Struct({
  attemptId: Id,
  pathId: Id,
  levelId: Id,
  revision: Schema.Int,
  grade: Grade,
  subject: Schema.String,
  level: Schema.Int,
  title: Schema.String,
  firstCorrect: Schema.Int,
  total: Schema.Int,
  stars: Schema.Int,
  earnedXp: Schema.Int,
})
export const Confirmation = Schema.Struct({ confirm: Schema.Literal(true), code: Code })

export const Purchase = Schema.Struct({
  item: Schema.Literals(["bow", "hat", "crown"]),
  price: Coins,
})
export const Rewards = Schema.Struct({
  prices: Schema.Record(Schema.String, Coins),
  owned: Schema.Array(Id),
  balance: Schema.Int,
  days: Schema.Array(Schema.Int),
})
