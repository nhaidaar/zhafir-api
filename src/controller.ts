import { HttpApiSchema } from "effect/http-api"

export const privateResponse = <A>(body: A) =>
  HttpApiSchema.withHeaders({ body, headers: { "cache-control": "private, no-store" } })
