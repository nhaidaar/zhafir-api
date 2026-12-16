import { betterAuth } from "better-auth"
import { bearer } from "better-auth/plugins/bearer"
import { emailOTP } from "better-auth/plugins/email-otp"
import { lte, lt, sql } from "drizzle-orm"
import { Effect } from "effect"
import { limits } from "../../database/schema"
import { Database } from "../../database/service"
import { AuthUnavailable } from "./error"

export function createAuth(
  binding: D1Database,
  secret: string,
  baseURL: string,
  digest: (input: string) => string,
  local: boolean,
) {
  return betterAuth({
    database: binding,
    baseURL,
    secret,
    telemetry: { enabled: false },
    plugins: [
      bearer({ requireSignature: true }),
      emailOTP({
        storeOTP: { hash: async (otp) => digest("otp:" + otp) },
        expiresIn: 300,
        allowedAttempts: 3,
        async sendVerificationOTP({ email, type, otp }) {
          if (!local) throw new AuthUnavailable()
          console.info("[local email]", email, type, otp)
        },
      }),
    ],
  }).api
}

export const consume = Effect.fn(function* (key: string, max: number, seconds: number) {
  const { db, batch } = yield* Database
  const now = Date.now()
  const result = yield* batch([
    db.delete(limits).where(lte(limits.expiresAt, now)),
    db
      .insert(limits)
      .values({ key, attempts: 1, expiresAt: now + seconds * 1000 })
      .onConflictDoUpdate({
        target: limits.key,
        set: { attempts: sql<number>`${limits.attempts} + 1` },
        setWhere: lt(limits.attempts, max),
      }),
  ]).pipe(Effect.mapError(() => new AuthUnavailable()))
  return result[1]!.meta.changes > 0
})
