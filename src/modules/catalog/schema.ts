import { Schema } from "effect"
import { Coins, Id, Positive, Subject as SubjectDetails, Topic } from "../curriculum/schema"

export const gradeQuery = { grade: Schema.Literals(["1", "2", "3", "4", "5", "6"]) }
export const Metadata = Schema.Struct({
  phase: Schema.Literals(["A", "B", "C"]),
  element: Schema.String,
  objective: Schema.String,
  subject: SubjectDetails,
  topic: Schema.NullOr(Topic),
})
export const Stop = Schema.Struct({
  id: Id,
  position: Positive,
  title: Schema.String,
  art: Schema.String,
  xp: Positive,
  coins: Coins,
})

export const Path = Schema.Struct({
  id: Schema.String,
  topic: Schema.NullOr(Schema.String),
  levelCount: Schema.Int,
})

export const Subject = Schema.Struct({
  ...SubjectDetails.fields,
  paths: Schema.mutable(Schema.Array(Path)),
})
