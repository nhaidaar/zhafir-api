import { Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"
import { FamilyAuth } from "../auth/http"
import { childHeaders, Revision, LevelPackage, Locked } from "./schema"
import { Id } from "../curriculum/schema"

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
