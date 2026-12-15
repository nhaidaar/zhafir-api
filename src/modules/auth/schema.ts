import { Schema } from "effect"
import { HttpApiSchema } from "effect/http-api"

export const RateLimited = Schema.Struct({ code: Schema.Literal("TooManyRequests") }).pipe(
  HttpApiSchema.status(429),
)

export const Email = Schema.Trim.check(
  Schema.isMaxLength(254),
  Schema.isPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/u),
)
export const Code = Schema.String.check(Schema.isPattern(/^[0-9]{6}$/u))
export const Token = Schema.Struct({ token: Schema.String, expiresAt: Schema.String })
