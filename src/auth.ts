import { createHmac } from "node:crypto"
import { betterAuth } from "better-auth"
import { isAPIError } from "better-auth/api"
import { bearer } from "better-auth/plugins/bearer"
import { emailOTP } from "better-auth/plugins/email-otp"
import { env } from "cloudflare:workers"
import { Context, Effect, Layer, Redacted, Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api"

function secret() {
  const {
    LOCAL_AUTH,
    BETTER_AUTH_SECRET,
  }: Env & { LOCAL_AUTH?: string; BETTER_AUTH_SECRET?: string } = env
  if (LOCAL_AUTH !== "1" || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32) {
    throw new Error("Local authentication unavailable")
  }
  return BETTER_AUTH_SECRET
}

export function digest(input: string) {
  return createHmac("sha256", secret()).update(input).digest("hex")
}

function auth() {
  return betterAuth({
    database: env.DB,
    baseURL: "http://127.0.0.1:8787",
    secret: secret(),
    telemetry: { enabled: false },
    plugins: [
      bearer({ requireSignature: true }),
      emailOTP({
        storeOTP: { hash: async (otp) => digest("otp:" + otp) },
        expiresIn: 300,
        allowedAttempts: 3,
        async sendVerificationOTP({ email, type, otp }) {
          console.info("[local email]", email, type, otp)
        },
      }),
    ],
  }).api
}

export const RateLimited = Schema.Struct({ code: Schema.Literal("TooManyRequests") }).pipe(
  HttpApiSchema.status(429),
)

// Better Auth's server API runs outside its HTTP rate limiter.
export function limit(key: string, max: number, seconds: number) {
  return Effect.gen(function* () {
    const now = Date.now()
    const results = yield* Effect.tryPromise({
      try: () =>
        env.DB.batch([
          env.DB.prepare("DELETE FROM auth_limits WHERE expires_at<=?").bind(now),
          env.DB.prepare(
            `INSERT INTO auth_limits (key, attempts, expires_at) VALUES (?,1,?)
             ON CONFLICT(key) DO UPDATE SET attempts=attempts+1 WHERE attempts<?`,
          ).bind(digest(key), now + seconds * 1000, max),
        ]),
      catch: () => new HttpApiError.ServiceUnavailable(),
    })
    if (!results[1]!.meta.changes) return yield* Effect.fail({ code: "TooManyRequests" as const })
  })
}

const Email = Schema.Trim.check(
  Schema.isMaxLength(254),
  Schema.isPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/u),
)
export const Code = Schema.String.check(Schema.isPattern(/^[0-9]{6}$/u))
const Token = Schema.Struct({ token: Schema.String, expiresAt: Schema.String })

export const authentication = HttpApiGroup.make("authentication").add(
  HttpApiEndpoint.post("code", "/auth/code", {
    payload: Schema.Struct({ email: Email }),
    success: HttpApiSchema.NoContent,
    error: [HttpApiError.BadRequest, RateLimited, HttpApiError.ServiceUnavailable],
  }).annotate(OpenApi.Summary, "Send an email code to register or sign in"),
  HttpApiEndpoint.post("signIn", "/auth/sign-in", {
    payload: Schema.Struct({ email: Email, code: Code }),
    success: HttpApiSchema.WithHeaders(Token, { "cache-control": Schema.String }),
    error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
  }).annotate(OpenApi.Summary, "Exchange a single-use code for a family session"),
)

function rejected(error: unknown) {
  return isAPIError(error) && error.statusCode < 500
}

export function sendCode(email: string, type: "sign-in" | "email-verification" = "sign-in") {
  return Effect.gen(function* () {
    yield* limit(type + ":" + email.toLowerCase(), 3, 60)
    yield* Effect.tryPromise({
      try: async () => {
        await auth().sendVerificationOTP({ body: { email, type } })
      },
      catch: (error) =>
        rejected(error) ? new HttpApiError.BadRequest() : new HttpApiError.ServiceUnavailable(),
    })
  })
}

function authenticated<A>(run: (api: ReturnType<typeof auth>) => Promise<A>) {
  return Effect.tryPromise({
    try: () => run(auth()),
    catch: (error) =>
      rejected(error) ? new HttpApiError.Unauthorized() : new HttpApiError.ServiceUnavailable(),
  })
}

const bearerHeaders = (token: string) => new Headers({ authorization: "Bearer " + token })
const privateHeaders = { "cache-control": "private, no-store" }

export function signIn(email: string, code: string) {
  return authenticated(async (api) => {
    const { headers } = await api.signInEmailOTP({
      body: { email, otp: code },
      returnHeaders: true,
    })
    const token = headers.get("set-auth-token")
    if (!token) throw new Error("Session unavailable")
    const session = await api.getSession({ headers: bearerHeaders(token) })
    if (!session) throw new Error("Session unavailable")
    return HttpApiSchema.withHeaders({
      body: { token, expiresAt: session.session.expiresAt.toISOString() },
      headers: privateHeaders,
    })
  })
}

export class Parent extends Context.Service<
  Parent,
  {
    id: string
    signedInAt: number
    email: string
    expiresAt: string
    headers: Headers
  }
>()("Parent") {}

export class FamilyAuth extends HttpApiMiddleware.Service<FamilyAuth, { provides: Parent }>()(
  "FamilyAuth",
  {
    security: { bearer: HttpApiSecurity.bearer },
    error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
  },
) {}

export const familyAuth = Layer.succeed(FamilyAuth, {
  bearer: (effect, { credential }) =>
    Effect.gen(function* () {
      const token = Redacted.value(credential)
      if (!token) return yield* new HttpApiError.Unauthorized()
      const headers = bearerHeaders(token)
      const result = yield* authenticated((api) => api.getSession({ headers }))
      if (!result) return yield* new HttpApiError.Unauthorized()
      return yield* Effect.provideService(effect, Parent, {
        id: result.user.id,
        signedInAt: result.session.createdAt.getTime(),
        email: result.user.email,
        expiresAt: result.session.expiresAt.toISOString(),
        headers,
      })
    }),
})

export const sessions = HttpApiGroup.make("sessions")
  .add(
    HttpApiEndpoint.get("session", "/auth/session", {
      success: HttpApiSchema.WithHeaders(
        Schema.Struct({ parentId: Schema.String, expiresAt: Schema.String }),
        { "cache-control": Schema.String },
      ),
    }).annotate(OpenApi.Summary, "Check the current family session"),
    HttpApiEndpoint.post("confirmationCode", "/auth/confirmation-code", {
      payload: Schema.Record(Schema.String, Schema.Never),
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.BadRequest, RateLimited, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Send a confirmation code to the signed-in parent"),
    HttpApiEndpoint.post("signOut", "/auth/sign-out", {
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Unauthorized, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Sign out on this device"),
  )
  .middleware(FamilyAuth)

export const currentSession = Effect.map(Parent, ({ id, expiresAt }) =>
  HttpApiSchema.withHeaders({
    body: { parentId: id, expiresAt },
    headers: privateHeaders,
  }),
)
export const signOut = Effect.gen(function* () {
  const { headers } = yield* Parent
  yield* authenticated((api) => api.signOut({ headers }))
})

export const confirmationCode = Effect.flatMap(Parent, ({ email }) =>
  sendCode(email, "email-verification"),
)

export function confirm(email: string, code: string) {
  return Effect.tryPromise({
    try: () => auth().verifyEmailOTP({ body: { email, otp: code } }),
    catch: (error) =>
      rejected(error) ? new HttpApiError.Forbidden() : new HttpApiError.ServiceUnavailable(),
  })
}
