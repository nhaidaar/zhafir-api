import { ConfigProvider, Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import { authConfig, configuration } from "../src/config"

it("prefers Worker settings and keeps fallback credentials redacted", async () => {
  const fallback = ConfigProvider.fromUnknown({
    LOCAL_AUTH: "1",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:8790",
  })
  const config = await Effect.runPromise(
    authConfig.pipe(
      Effect.provide(configuration({ LOCAL_AUTH: "0" })),
      Effect.provide(ConfigProvider.layer(fallback)),
    ),
  )
  expect(config.local).toBe(false)
  expect(config.baseURL).toBe("http://localhost:8790")
  expect(Redacted.value(config.secret)).toBe("a".repeat(32))
  expect(String(config.secret)).not.toContain("a".repeat(32))
})
