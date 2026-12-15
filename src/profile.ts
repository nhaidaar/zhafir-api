import { env } from "cloudflare:workers"
import { Context, Effect, Layer, Redacted } from "effect"
import { HttpApiError, HttpApiMiddleware, HttpApiSecurity } from "effect/http-api"

export class Profile extends Context.Service<Profile, { id: string; grade: number }>()("Profile") {}

export class DemoAuth extends HttpApiMiddleware.Service<DemoAuth, { provides: Profile }>()(
  "DemoAuth",
  { security: { bearer: HttpApiSecurity.bearer }, error: HttpApiError.Unauthorized },
) {}

// shortcut: local fixtures only, replace with family authentication before hosting.
const profiles = new Map([
  ["local-3-a", { id: "dara", grade: 3 }],
  ["local-3-b", { id: "adi", grade: 3 }],
  ["local-4-a", { id: "ayu", grade: 4 }],
])

export const demoAuth = Layer.succeed(DemoAuth, {
  bearer: (effect, { credential }) => {
    const profile = profiles.get(Redacted.value(credential))
    if (!profile || !("LOCAL_DEMO" in env) || env.LOCAL_DEMO !== "1") {
      return Effect.fail(new HttpApiError.Unauthorized())
    }
    return Effect.provideService(effect, Profile, profile)
  },
})
