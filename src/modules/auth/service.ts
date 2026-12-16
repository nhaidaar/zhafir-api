import { createHmac } from "node:crypto"
import { isAPIError } from "better-auth/api"
import { Context, Effect, Layer, Redacted } from "effect"
import { deliverCode } from "./resend"
import { authConfig, resendConfig } from "../../config"
import { Database } from "../../database/service"
import { consume, createAuth } from "./data"
import {
  AuthUnavailable,
  ConfirmationRejected,
  InvalidEmail,
  InvalidSession,
  TooManyRequests,
} from "./error"

export class Parent extends Context.Service<
  Parent,
  {
    id: string
    email: string
    signedInAt: number
    expiresAt: string
    token: string
  }
>()("Parent") {}

const bearer = (token: string) => new Headers({ authorization: "Bearer " + token })

const make = Effect.gen(function* () {
  const { binding } = yield* Database
  const config = yield* Effect.option(authConfig)
  const credentials = yield* Effect.cached(
    Effect.gen(function* () {
      if (config._tag === "None") return yield* new AuthUnavailable()
      const { local, baseURL } = config.value
      const mail = local
        ? undefined
        : yield* resendConfig.pipe(Effect.mapError(() => new AuthUnavailable()))
      if (mail && (!mail.RESEND_FROM.trim() || !Redacted.value(mail.RESEND_API_KEY).trim())) {
        return yield* new AuthUnavailable()
      }
      const secret = Redacted.value(config.value.secret)
      if (secret.length < 32) return yield* new AuthUnavailable()
      const digest = (input: string) => createHmac("sha256", secret).update(input).digest("hex")
      return { digest, mail, api: createAuth(binding, secret, baseURL, digest, local) }
    }),
  )
  function call<A, E>(run: (api: ReturnType<typeof createAuth>) => Promise<A>, rejected: E) {
    return Effect.flatMap(credentials, ({ api }) =>
      Effect.tryPromise({
        try: () => run(api),
        catch: (error) =>
          isAPIError(error) && error.statusCode < 500 ? rejected : new AuthUnavailable(),
      }),
    )
  }
  const limit = Effect.fn(function* (key: string, max: number, seconds: number) {
    const { digest } = yield* credentials
    if (!(yield* consume(digest(key), max, seconds))) return yield* new TooManyRequests()
  })
  const session = Effect.fn(function* (token: string) {
    if (!token) return yield* new InvalidSession()
    const result = yield* call(
      (api) => api.getSession({ headers: bearer(token) }),
      new InvalidSession(),
    )
    if (!result) return yield* new InvalidSession()
    return {
      id: result.user.id,
      email: result.user.email,
      token,
      signedInAt: result.session.createdAt.getTime(),
      expiresAt: result.session.expiresAt.toISOString(),
    }
  })
  return {
    session,
    limit,
    digest: Effect.map(credentials, (c) => c.digest),
    send: Effect.fn(function* (email: string, type: "sign-in" | "email-verification") {
      const { mail } = yield* credentials
      const address = email.toLowerCase()
      yield* limit(type + ":" + address, 3, 60)
      if (!mail) {
        yield* call((api) => api.sendVerificationOTP({ body: { email, type } }), new InvalidEmail())
        return
      }
      // Better Auth catches delivery callback failures. Await Resend here so failures return 503.
      const otp = yield* call(
        (api) => api.createVerificationOTP({ body: { email: address, type } }),
        new InvalidEmail(),
      )
      yield* deliverCode(mail, address, type, otp)
    }),
    signIn: Effect.fn(function* (email: string, code: string) {
      const { headers } = yield* call(
        (api) =>
          api.signInEmailOTP({
            body: { email, otp: code },
            returnHeaders: true,
          }),
        new InvalidSession(),
      )
      const token = headers.get("set-auth-token")
      if (!token) return yield* new AuthUnavailable()
      const { expiresAt } = yield* session(token)
      return { token, expiresAt }
    }),
    signOut: (token: string) =>
      call((api) => api.signOut({ headers: bearer(token) }), new InvalidSession()).pipe(
        Effect.asVoid,
      ),
    confirm: (email: string, code: string) =>
      call((api) => api.verifyEmailOTP({ body: { email, otp: code } }), new ConfirmationRejected()),
  }
})

export class AuthService extends Context.Service<AuthService, Effect.Success<typeof make>>()(
  "AuthService",
) {
  static readonly layer = Layer.effect(this, make)
}
