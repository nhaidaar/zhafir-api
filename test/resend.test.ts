import { env } from "cloudflare:workers"
import { expect, it, vi } from "vitest"
import { createWorker } from "../src/worker"

const email = "parent@example.test"
const settings = {
  DB: env.DB,
  MEDIA: env.MEDIA,
  LOCAL_AUTH: "0",
  BETTER_AUTH_SECRET: crypto.randomUUID(),
  BETTER_AUTH_URL: "https://api.zhafir-staging.naufal.work",
  RESEND_API_KEY: "test-only",
  RESEND_FROM: "Zhafir <kode@example.test>",
}

function client(config = settings) {
  const worker = createWorker(config)
  return (path: string, body: object, token?: string) =>
    worker.fetch(
      new Request(settings.BETTER_AUTH_URL + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token && { authorization: "Bearer " + token }),
        },
        body: JSON.stringify(body),
      }),
    )
}

it("sends separate sign-in and confirmation emails without logging the codes", async () => {
  using log = vi.spyOn(console, "info").mockImplementation(() => {})
  const messages: { subject: string; text: string; from: string; to: string[] }[] = []
  using mail = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    expect(url).toBe("https://api.resend.com/emails")
    const request = new Request(url, init)
    expect(request.redirect).toBe("manual")
    expect(request.headers.get("authorization")).toBe("Bearer test-only")
    messages.push(JSON.parse(String(init?.body)))
    return Response.json({ id: crypto.randomUUID() })
  })
  const post = client()
  const sent = await post("/auth/code", { email })
  expect(sent.status).toBe(204)
  expect(await sent.text()).toBe("")
  const code = (index: number) => messages[index]!.text.match(/\b\d{6}\b/)![0]
  expect(messages[0]?.subject).toMatch(/masuk/i)
  const login = await post("/auth/sign-in", { email, code: code(0) })
  expect(login.status).toBe(200)
  const { token } = await login.json<{ token: string }>()
  expect((await post("/auth/confirmation-code", {}, token)).status).toBe(204)
  expect(messages[1]?.subject).toMatch(/konfirmasi/i)
  expect((await post("/family/pin", { pin: "264951", code: code(1) }, token)).status).toBe(204)
  expect(mail).toHaveBeenCalledTimes(2)
  for (const message of messages) {
    expect(message).toMatchObject({ from: settings.RESEND_FROM, to: [email] })
    expect(message.text).toContain("5 menit")
    expect(message.subject).not.toMatch(/\d{6}/)
  }
  expect(log).not.toHaveBeenCalledWith(
    "[local email]",
    expect.anything(),
    expect.anything(),
    expect.anything(),
  )
})

it("sends to a second recipient without pre-registration", async () => {
  using mail = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ id: "accepted" }))
  const other = "other+staging@example.test"
  expect((await client()("/auth/code", { email: other })).status).toBe(204)
  expect(JSON.parse(String(mail.mock.calls[0]![1]?.body)).to).toEqual([other])
})

it("rejects malformed recipients before delivery", async () => {
  using mail = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected delivery"))
  const post = client()
  for (const email of ["one,two@example.test", "user..name@example.test", "broken@"]) {
    expect((await post("/auth/code", { email })).status).toBe(400)
  }
  expect(mail).not.toHaveBeenCalled()
})

it.each(["RESEND_API_KEY", "RESEND_FROM", "BETTER_AUTH_SECRET"])(
  "fails closed with empty %s",
  async (key) => {
    using log = vi.spyOn(console, "info").mockImplementation(() => {})
    using mail = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected delivery"))
    const post = client({ ...settings, [key]: "" })
    expect((await post("/auth/code", { email })).status).toBe(503)
    expect(log).not.toHaveBeenCalled()
    expect(mail).not.toHaveBeenCalled()
  },
)

it.each(["rejected", "redirect", "invalid", "timeout"])(
  "keeps %s delivery failures private",
  async (failure) => {
    using log = vi.spyOn(console, "info").mockImplementation(() => {})
    using mail = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      if (failure === "timeout") throw new Error("provider details")
      if (failure === "redirect") return Response.redirect("https://other.example.test", 307)
      return Response.json(
        { message: "provider details" },
        { status: failure === "rejected" ? 403 : 200 },
      )
    })
    const response = await client()("/auth/code", { email })
    expect(response.status).toBe(503)
    expect(await response.text()).not.toMatch(/provider details|test-only|parent@example/)
    expect(mail).toHaveBeenCalledTimes(1)
    expect(log).not.toHaveBeenCalled()
  },
)

it("limits real sends and normalizes mixed case", async () => {
  using mail = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ id: crypto.randomUUID() }))
  const post = client()
  for (let i = 0; i < 3; i++) {
    expect((await post("/auth/code", { email: email.toUpperCase() })).status).toBe(204)
  }
  expect((await post("/auth/code", { email })).status).toBe(429)
  expect(mail).toHaveBeenCalledTimes(3)
})
