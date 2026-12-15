import { Effect, Layer } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { api } from "../../http"
import { privateResponse } from "../../controller"
import { LevelService } from "./service"

export const levelErrors = {
  LevelNotFound: () => Effect.fail(new HttpApiError.NotFound()),
  LevelLocked: () => Effect.fail({ code: "LevelLocked" as const }),
  LevelUnavailable: () => Effect.fail(new HttpApiError.ServiceUnavailable()),
}

export const downloads = HttpApiBuilder.group(
  api,
  "downloads",
  Effect.fn(function* (handlers) {
    const levels = yield* LevelService
    return handlers.handle("level", ({ params, query, headers }) =>
      levels
        .load(headers["x-child-id"], params.pathId, params.levelId, query.revision)
        .pipe(Effect.map(privateResponse), Effect.catchTags(levelErrors)),
    )
  }),
).pipe(Layer.provide(LevelService.layer))
