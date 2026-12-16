import { Schema } from "effect"
import { HttpApiSchema } from "effect/http-api"

export const RateLimited = Schema.Struct({ code: Schema.Literal("TooManyRequests") }).pipe(
  HttpApiSchema.status(429),
)

export const Email = Schema.Trim.check(
  Schema.isMaxLength(254),
  // Match the addresses accepted by Better Auth before issuing a server-side code.
  Schema.isPattern(
    /^(?:[a-z0-9_'+-]+\.)*[a-z0-9_'+-]*[a-z0-9_+-]@(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i,
  ),
)
export const Code = Schema.String.check(Schema.isPattern(/^[0-9]{6}$/u))
export const Token = Schema.Struct({ token: Schema.String, expiresAt: Schema.String })
