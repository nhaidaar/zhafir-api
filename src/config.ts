import { Config, ConfigProvider, Effect } from "effect"

// Worker bindings take priority. Bun and local tools load .env into the process provider.
export function configuration(bindings: object) {
  return ConfigProvider.layerAdd(
    ConfigProvider.fromUnknown(bindings, { preserveEmptyStrings: true }),
    { asPrimary: true },
  )
}

export const authConfig = Effect.gen(function* () {
  const local = yield* Config.String("LOCAL_AUTH").pipe(Config.withDefault("0"))
  const secret = yield* Config.Redacted("BETTER_AUTH_SECRET")
  const baseURL = yield* Config.String("BETTER_AUTH_URL").pipe(
    Config.withDefault("http://127.0.0.1:8787"),
  )
  return { local: local === "1", secret, baseURL }
})

export const stagingResend = Config.String("STAGING_RESEND").pipe(Config.withDefault("0"))
export const stagingAuthSecret = Config.Redacted("STAGING_BETTER_AUTH_SECRET")
export const resendBindings = {
  RESEND_API_KEY: Config.Redacted("RESEND_API_KEY"),
  RESEND_FROM: Config.String("RESEND_FROM"),
}
export const resendConfig = Config.all(resendBindings)
