import { Effect, Schema, SchemaTransformation } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"

import { FamilyAuth, Parent } from "./auth"
import { Grade, Id, Level, Positive } from "./content"

export const childHeaders = {
  "x-child-id": Id.annotate({
    description:
      "Choose a child from the signed-in family. Use the original child for offline retries.",
  }),
}

const Revision = Schema.String.check(Schema.isPattern(/^[1-9][0-9]*$/u)).pipe(
  Schema.decodeTo(Positive, SchemaTransformation.numberFromString),
)

const LevelPackage = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Positive,
  grade: Grade,
  pathId: Id,
  position: Positive,
  xp: Positive,
  ...Level.fields,
})

const Locked = Schema.Struct({ code: Schema.Literal("LevelLocked") }).pipe(
  HttpApiSchema.status(409),
)

export const downloads = HttpApiGroup.make("downloads")
  .add(
    HttpApiEndpoint.get("level", "/paths/:pathId/levels/:levelId", {
      headers: childHeaders,
      params: { pathId: Id, levelId: Id },
      query: { revision: Schema.optionalKey(Revision) },
      success: HttpApiSchema.WithHeaders(LevelPackage, { "cache-control": Schema.String }),
      error: [HttpApiError.NotFound, Locked, HttpApiError.ServiceUnavailable],
    })
      .annotate(OpenApi.Summary, "Download an unlocked level with offline answers")
      .annotate(
        OpenApi.Description,
        "The profile determines the grade. Omit revision for the current release, or send the map revision to resume a download.",
      ),
  )
  .middleware(FamilyAuth)

const decodeLevel = Schema.decodeUnknownSync(Schema.fromJsonString(Level))

export function loadLevel(
  db: D1Database,
  childId: string,
  pathId: string,
  levelId: string,
  revision?: number,
) {
  return Effect.gen(function* () {
    const parent = yield* Parent
    const row = yield* Effect.tryPromise({
      try: async () => {
        const result = await db
          .prepare(
            `
              SELECT p.grade, p.revision, p.position, p.xp, l.content,
                p.position > 1 AND NOT EXISTS (
                  SELECT 1 FROM placements prev JOIN receipts a
                    ON a.grade=prev.grade AND a.path_id=prev.path_id AND a.level_id=prev.level_id
                  WHERE prev.revision=p.revision AND prev.grade=p.grade AND prev.path_id=p.path_id
                    AND prev.position=p.position-1 AND a.profile_id=c.id
                ) AS locked
              FROM placements p JOIN lesson_packages l USING(revision,level_id)
              JOIN children c ON c.grade=p.grade
              WHERE c.id=? AND c.parent_id=? AND p.path_id=? AND p.level_id=?
                AND p.revision=COALESCE(?,(SELECT MAX(revision) FROM publications))
            `,
          )
          .bind(childId, parent.id, pathId, levelId, revision ?? null)
          .first<{
            grade: number
            revision: number
            position: number
            xp: number
            content: string
            locked: number
          }>()
        return result && { ...result, content: decodeLevel(result.content) }
      },
      catch: () => new HttpApiError.ServiceUnavailable(),
    })
    if (!row) return yield* new HttpApiError.NotFound()
    if (row.locked) return yield* Effect.fail({ code: "LevelLocked" as const })
    return {
      schemaVersion: 1 as const,
      grade: row.grade,
      pathId,
      revision: row.revision,
      position: row.position,
      xp: row.xp,
      ...row.content,
    }
  })
}
