import { Schema } from "effect"
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
  OpenApi,
} from "effect/http-api"
import { Grade, Id, Positive } from "../curriculum/schema"
import { gradeQuery, Metadata, Stop, Subject } from "./schema"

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

export const catalogApi = HttpApi.make("Zhafir")
  .add(
    catalog,
    HttpApiGroup.make("system").add(
      HttpApiEndpoint.get("health", "/health", {
        success: Schema.Struct({ status: Schema.Literal("ok") }),
      }).annotate(OpenApi.Summary, "Check Worker liveness"),
    ),
  )
  .annotate(HttpApi.PayloadParseOptions, { onExcessProperty: "error" })
  .annotate(OpenApi.Title, "Zhafir")
  .annotate(OpenApi.Version, "0.1.0")
  .middleware(HttpApiMiddleware.ProblemDetails)
