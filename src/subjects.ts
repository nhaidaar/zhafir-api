import { Effect, Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup, OpenApi } from "effect/http-api"

import { Grade, Id, Positive, Subject as SubjectDetails, Topic } from "./content"

const gradeQuery = { grade: Schema.Literals(["1", "2", "3", "4", "5", "6"]) }
const Metadata = Schema.Struct({
  phase: Schema.Literals(["A", "B", "C"]),
  element: Schema.String,
  objective: Schema.String,
  subject: SubjectDetails,
  topic: Schema.NullOr(Topic),
})
const decodeMetadata = Schema.decodeUnknownSync(Schema.fromJsonString(Metadata))
const Stop = Schema.Struct({
  id: Id,
  position: Positive,
  title: Schema.String,
  art: Schema.String,
  xp: Positive,
})

const Path = Schema.Struct({
  id: Schema.String,
  topic: Schema.NullOr(Schema.String),
  levelCount: Schema.Int,
})

const Subject = Schema.Struct({
  ...SubjectDetails.fields,
  paths: Schema.mutable(Schema.Array(Path)),
})

export const catalog = HttpApiGroup.make("catalog").add(
  HttpApiEndpoint.get("subjects", "/subjects", {
    query: gradeQuery,
    success: Schema.Struct({ grade: Schema.Int, subjects: Schema.Array(Subject) }),
    error: HttpApiError.ServiceUnavailable,
  }).annotate(OpenApi.Summary, "List subjects and paths for a grade"),
  HttpApiEndpoint.get("path", "/paths/:pathId", {
    params: { pathId: Id },
    query: gradeQuery,
    success: Schema.Struct({
      ...Metadata.fields,
      grade: Grade,
      pathId: Id,
      revision: Positive,
      levels: Schema.Array(Stop),
    }),
    error: [HttpApiError.NotFound, HttpApiError.ServiceUnavailable],
  }).annotate(OpenApi.Summary, "Preview the latest published map for a grade"),
)

type Row = typeof Path.Type & { subject: string; name: string; art: string }

export function listSubjects(db: D1Database, grade: number) {
  return Effect.tryPromise({
    try: async () => {
      const { results } = await db
        .prepare(
          `
            SELECT json_extract(m.details,'$.subject.id') AS subject,
                   json_extract(m.details,'$.subject.name') AS name,
                   json_extract(m.details,'$.subject.art') AS art,
                   m.path_id AS id, json_extract(m.details,'$.topic.name') AS topic,
                   COUNT(*) AS levelCount
            FROM maps m JOIN placements p USING(revision,grade,path_id)
            WHERE m.grade=? AND m.revision=(SELECT MAX(revision) FROM publications)
            GROUP BY m.path_id
            ORDER BY m.subject_order, topic, m.path_id
          `,
        )
        .bind(grade)
        .all<Row>()
      const subjects = new Map<string, typeof Subject.Type>()
      for (const { subject: id, name, art, ...path } of results) {
        const subject = subjects.get(id) ?? { id, name, art, paths: [] }
        subject.paths.push(path)
        subjects.set(id, subject)
      }
      return { grade, subjects: [...subjects.values()] }
    },
    catch: () => new HttpApiError.ServiceUnavailable(),
  })
}

export function getPath(db: D1Database, grade: number, pathId: string) {
  return Effect.gen(function* () {
    const path = yield* Effect.tryPromise({
      try: async () => {
        const { results } = await db
          .prepare(
            `
              SELECT m.revision, m.details, p.position, p.xp, p.level_id AS id,
                     json_extract(l.content,'$.title') AS title, json_extract(l.content,'$.art') AS art
              FROM maps m JOIN placements p USING(revision,grade,path_id)
              JOIN lesson_packages l ON l.revision=p.revision AND l.level_id=p.level_id
              WHERE m.grade=? AND m.path_id=? AND m.revision=(SELECT MAX(revision) FROM publications)
              ORDER BY p.position
            `,
          )
          .bind(grade, pathId)
          .all<typeof Stop.Type & { revision: number; details: string }>()
        const first = results[0]
        if (!first) return
        return {
          ...decodeMetadata(first.details),
          grade,
          pathId,
          revision: first.revision,
          levels: results.map(({ id, position, title, art, xp }) => ({
            id,
            position,
            title,
            art,
            xp,
          })),
        }
      },
      catch: () => new HttpApiError.ServiceUnavailable(),
    })
    if (!path) return yield* new HttpApiError.NotFound()
    return path
  })
}
