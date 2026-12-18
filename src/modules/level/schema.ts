import { Schema, SchemaTransformation } from "effect"
import { HttpApiSchema } from "effect/http-api"
import { BundledIllustration, Coins, Grade, Id, Level, Positive } from "../curriculum/schema"

export const childHeaders = {
  "x-child-id": Id.annotate({
    description:
      "Choose a child from the signed-in family. Use the original child for offline retries.",
  }),
}

export const Revision = Schema.String.check(Schema.isPattern(/^[1-9][0-9]*$/u)).pipe(
  Schema.decodeTo(Positive, SchemaTransformation.numberFromString),
)

export const LevelPackage = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Positive,
  grade: Grade,
  pathId: Id,
  position: Positive,
  xp: Positive,
  coins: Coins,
  ...Level.fields,
  lesson: Schema.Struct({
    ...Level.fields.lesson.fields,
    artwork: Schema.NonEmptyArray(
      Schema.Union([
        BundledIllustration,
        Schema.String.check(Schema.isPattern(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/u)),
      ]),
    ),
  }),
})

export const Locked = Schema.Struct({ code: Schema.Literal("LevelLocked") }).pipe(
  HttpApiSchema.status(409),
)
