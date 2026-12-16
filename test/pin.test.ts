import { expect, it, vi } from "vitest"
import { env } from "cloudflare:workers"
import { child, pin, signIn } from "./fixtures"

const runtime = vi.hoisted(() => ({ limited: false, refusals: 0 }))

vi.mock("node:crypto", async (importOriginal) => {
  const crypto = await importOriginal<typeof import("node:crypto")>()
  return {
    ...crypto,
    pbkdf2Sync(...args: Parameters<typeof crypto.pbkdf2Sync>) {
      if (runtime.limited && args[2] > 100_000) {
        runtime.refusals++
        throw new RangeError("Pbkdf2 failed: iteration counts above 100000 are not supported")
      }
      return crypto.pbkdf2Sync(...args)
    },
  }
})

it("sets and verifies the same parent PIN across hosted and local runtime limits", async () => {
  const token = await signIn()
  // The default export is loaded before the mock. Construct a Worker under this limit.
  vi.resetModules()
  const { createWorker } = await import("../src/worker")
  const worker = createWorker(env)
  const request = (path: string, body: object) =>
    worker.fetch(
      new Request("https://zhafir.test" + path, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + token },
        body: JSON.stringify(body),
      }),
    )
  const verify = (value: string) => request("/family/pin/verify", { pin: value })
  runtime.limited = true
  expect((await request("/family/pin", { pin })).status).toBe(204)
  runtime.limited = false
  expect((await verify(pin)).status).toBe(204)
  runtime.limited = true
  expect((await verify("999999")).status).toBe(403)
  expect((await request("/family/children", { ...child, pin, consent: true })).status).toBe(201)
  expect(runtime.refusals).toBeGreaterThan(0)
}, 15_000)
