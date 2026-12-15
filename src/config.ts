import { Config, ConfigProvider, Effect } from "effect"

// Worker bindings take priority. Bun and local tools load .env into the process provider.
export function configuration(bindings: object) {
  return ConfigProvider.layerAdd(ConfigProvider.fromUnknown(bindings), { asPrimary: true })
}

export const authConfig = Effect.gen(function* () {
  const local = yield* Config.String("LOCAL_AUTH").pipe(Config.withDefault("0"))
  const secret = yield* Config.Redacted("BETTER_AUTH_SECRET")
  const baseURL = yield* Config.String("BETTER_AUTH_URL").pipe(
    Config.withDefault("http://127.0.0.1:8787"),
  )
  return { local: local === "1", secret, baseURL }
})
