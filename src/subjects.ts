import { Effect, Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup, OpenApi } from "effect/http-api"

const Path = Schema.Struct({
  id: Schema.String,
  topic: Schema.NullOr(Schema.String),
  levelCount: Schema.Int,
})

const Subject = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  art: Schema.String,
  paths: Schema.mutable(Schema.Array(Path)),
})

export const catalog = HttpApiGroup.make("catalog").add(
  HttpApiEndpoint.get("subjects", "/subjects", {
    query: { grade: Schema.Literals(["1", "2", "3", "4", "5", "6"]) },
    success: Schema.Struct({ grade: Schema.Int, subjects: Schema.Array(Subject) }),
    error: HttpApiError.ServiceUnavailable,
  }).annotate(OpenApi.Summary, "List subjects and paths for a grade"),
)

type Row = typeof Path.Type & { subject: string; name: string; art: string }

export function listSubjects(db: D1Database, grade: number) {
  return Effect.tryPromise({
    try: async () => {
      const { results } = await db
        .prepare(
          `
            SELECT s.id AS subject, s.name, s.art, p.id, p.topic, COUNT(l.id) AS levelCount
            FROM paths p JOIN subjects s ON s.id = p.subject_id
            LEFT JOIN levels l ON l.grade = p.grade AND l.path_id = p.id
            WHERE p.grade = ?
            GROUP BY p.grade, p.id
            ORDER BY s.position, p.topic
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
