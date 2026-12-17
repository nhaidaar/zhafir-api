import { exports } from "cloudflare:workers"
import { expect, it, vi } from "vitest"
import {
  email,
  request,
  signInCode,
  signIn,
  pin,
  child,
  create,
  parent,
  addChild,
} from "./fixtures"

it("issues a parent session once per email code without putting the code in the HTTP response", async () => {
  const code = await signInCode(email)
  const login = await request("/auth/sign-in", { email, code })
  expect(login.status).toBe(200)
  expect(login.headers.get("cache-control")).toContain("no-store")
  expect(login.headers.has("set-cookie")).toBe(false)
  expect(await login.json()).toEqual({
    token: expect.stringMatching(/^.+\..+$/),
    expiresAt: expect.any(String),
  })
  expect((await request("/auth/sign-in", { email, code })).status).toBe(401)
})

it("signs out one device and keeps the other session for the same parent", async () => {
  const first = await signIn()
  const second = await signIn()
  expect(first).not.toBe(second)
  const session = (token?: string) => request("/auth/session", undefined, token)
  expect((await session()).status).toBe(401)
  expect((await session(first.split(".")[0])).status).toBe(401)
  const current = await session(first)
  expect(current.status).toBe(200)
  expect(current.headers.get("cache-control")).toContain("no-store")
  const { parentId } = await current.json<{ parentId: string }>()
  expect(parentId).toBeTruthy()
  expect((await request("/auth/sign-out", {}, first)).status).toBe(204)
  expect((await session(first)).status).toBe(401)
  expect((await request("/auth/sign-out", {}, first)).status).toBe(401)
  expect(await (await session(second)).json()).toEqual({ parentId, expiresAt: expect.any(String) })
})

it("refuses expired email codes and expired sessions", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    const code = await signInCode(email)
    vi.setSystemTime(Date.now() + 301_000)
    expect((await request("/auth/sign-in", { email, code })).status).toBe(401)
    const token = await signIn()
    const current = await request("/auth/session", undefined, token)
    const { expiresAt } = await current.json<{ expiresAt: string }>()
    vi.setSystemTime(new Date(Date.parse(expiresAt) + 1_000))
    expect((await request("/auth/session", undefined, token)).status).toBe(401)
  } finally {
    vi.useRealTimers()
  }
})

it("limits repeated code deliveries to the same mailbox and allows a later retry", async () => {
  for (let i = 0; i < 3; i++) await signInCode(email)
  const rejected = await request("/auth/code", { email: email.toUpperCase() })
  expect(rejected.status).toBe(429)
  await signInCode("other@example.test")
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    vi.setSystemTime(Date.now() + 61_000)
    await signInCode(email)
  } finally {
    vi.useRealTimers()
  }
})

it("keeps invalid payloads private and limits wrong guesses for each code", async () => {
  const badEmail = await request("/auth/code", { email: "broken@" })
  expect(badEmail.status).toBe(400)
  expect(await badEmail.text()).not.toContain("broken@")
  const code = await signInCode(email)
  const wrong = code === "000000" ? "000001" : "000000"
  for (const guess of [wrong, wrong, wrong, code]) {
    const failed = await request("/auth/sign-in", { email, code: guess })
    expect(failed.status).toBe(401)
    expect(await failed.text()).not.toContain(guess)
  }
  expect(await signIn()).toBeTruthy()
})

it("creates only one session when the same code is confirmed twice concurrently", async () => {
  const code = await signInCode(email)
  const confirm = () => request("/auth/sign-in", { email, code })
  const responses = await Promise.all([confirm(), confirm()])
  expect(responses.map((response) => response.status).sort()).toEqual([200, 401])
})

const family = (token: string) => request("/family", undefined, token)

it("requires a parent PIN and explicit consent before saving each child's profile", async () => {
  const token = await signIn()
  const data = { ...child, consent: true, pin }
  expect((await create(token, data)).status).toBe(403)
  expect((await request("/family/pin", { pin }, token)).status).toBe(204)
  expect((await request("/family/pin", { pin: "666666" }, token)).status).toBe(403)
  expect((await create(token, { ...child, pin })).status).toBe(400)
  expect((await create(token, { ...data, consent: false })).status).toBe(400)
  expect((await create(token, { ...data, pin: "666666" })).status).toBe(403)
  expect(await (await family(token)).json()).toEqual({ pinSet: true, children: [] })
  const created = await create(token, { ...data, name: "  Dara  " })
  expect(created.status).toBe(201)
  const { id } = await created.json<{ id: string }>()
  expect(id).toBeTruthy()
  const saved = await family(await signIn())
  expect(saved.headers.get("cache-control")).toContain("no-store")
  expect(await saved.json()).toEqual({
    pinSet: true,
    children: [{ id, ...child, xp: 0, consentedAt: expect.any(String) }],
  })
})

async function confirmationCode(token: string, address = email) {
  using mail = vi.spyOn(console, "info").mockImplementation(() => {})
  const response = await request("/auth/confirmation-code", {}, token)
  expect(response.status).toBe(204)
  expect(mail).toHaveBeenCalledWith(
    "[local email]",
    address,
    "email-verification",
    expect.stringMatching(/^\d{6}$/),
  )
  return mail.mock.calls.at(-1)![3] as string
}

it("throttles failed PIN attempts across devices and requires a fresh email code for recovery", async () => {
  const token = await parent()
  const other = await signIn()
  const valid = { ...child, consent: true, pin }
  const wrong = { ...valid, pin: "210543" }
  for (let i = 0; i < 5; i++) expect((await create(token, wrong)).status).toBe(403)
  expect((await create(other, valid)).status).toBe(429)
  const replace = (code: string) => request("/family/pin", { pin: "064000", code }, other)
  expect((await replace(await signInCode(email))).status).toBe(403)
  const code = await confirmationCode(other)
  expect((await replace(code)).status).toBe(204)
  expect((await replace(code)).status).toBe(403)
  expect((await create(token, valid)).status).toBe(403)
  expect((await create(other, { ...valid, pin: "064000" })).status).toBe(201)
})

it("requires fresh confirmation if initial PIN setup was postponed", async () => {
  const token = await signIn()
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    vi.setSystemTime(Date.now() + 301_000)
    expect((await request("/family/pin", { pin }, token)).status).toBe(403)
    const code = await confirmationCode(token)
    expect((await request("/family/pin", { pin, code }, token)).status).toBe(204)
  } finally {
    vi.useRealTimers()
  }
})

function edit(token: string, id: string, changes: object) {
  return request("/family/children/" + id, { pin, ...changes }, token, "PATCH")
}

it("keeps same-name siblings distinct and restricts edits to the owning parent", async () => {
  const token = await parent()
  const a = await addChild(token)
  const b = await addChild(token)
  expect(a).not.toBe(b)
  const outsider = await parent("second@example.test")
  expect(await (await family(outsider)).json()).toEqual({ pinSet: true, children: [] })
  expect((await edit(outsider, a, { grade: 4 })).status).toBe(404)
  expect((await edit(token, a, { grade: 4, pin: "999000" })).status).toBe(403)
  expect(
    (await edit(token, a, { grade: 4, avatar: "earth", companion: "luna", name: "  Ela  " }))
      .status,
  ).toBe(204)
  expect((await edit(token, b, { name: "Mila" })).status).toBe(204)
  expect(await (await family(token)).json()).toMatchObject({
    children: [
      { id: a, name: "Ela", grade: 4, avatar: "earth", companion: "luna" },
      { id: b, ...child, name: "Mila" },
    ],
  })
})

it("matches Flutter nickname, avatar, companion and grade limits without accepting client-owned fields", async () => {
  const token = await parent()
  const name = "Ayu Pratiwié".normalize("NFD")
  const id = await addChild(token, { name, companion: undefined })
  for (const change of [
    { name: " " },
    { name: "Dara3" },
    { name: name + "X" },
    { grade: 0 },
    { grade: 7 },
    { grade: 2.5 },
    { avatar: "luna" },
    { companion: "beru" },
    { xp: 100 },
    { parentId: "other" },
    { consentedAt: "2025-01-01" },
    { id: "other" },
    { pin: "123" },
  ]) {
    expect((await create(token, { pin, consent: true, ...child, ...change })).status).toBe(400)
    expect((await edit(token, id, change)).status).toBe(400)
  }
  expect((await edit(token, id, {})).status).toBe(400)
  expect(await (await family(token)).json()).toMatchObject({
    children: [{ id, name, companion: "rubi" }],
  })
})

const orchard = "/paths/b-mtk/levels/b-mtk-1"
const unlocked = "/paths/b-mtk/levels/b-mtk-2"
const attempt = {
  pathId: "b-mtk",
  levelId: "b-mtk-1",
  attemptId: "offline",
  expectedGrade: 3,
  revision: 1,
  answers: [
    { questionId: "four", input: ["8 jeruk"] },
    { questionId: "equal", input: ["3 × 2", "2 + 2 + 2"] },
    { questionId: "five", input: ["10"] },
  ],
}

function play(token: string, id?: string, path = "/quiz/submissions") {
  const body = path === "/quiz/submissions" ? JSON.stringify(attempt) : undefined
  return exports.default.fetch("https://zhafir.test" + path, {
    method: body ? "POST" : "GET",
    body,
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      ...(id && { "x-child-id": id }),
    },
  })
}

it("checks the family and selected child on every download and submission, including delayed offline retries", async () => {
  const token = await parent()
  const a = await addChild(token)
  const b = await addChild(token)
  const outsider = await parent("elsewhere@example.test")
  expect((await request("/family/children/" + a + "/progress", undefined, outsider)).status).toBe(
    404,
  )
  for (const path of [orchard, "/quiz/submissions"]) {
    expect((await play("local-3-a", a, path)).status).toBe(401)
    expect((await play(token, undefined, path)).status).toBe(400)
    expect((await play(outsider, a, path)).status).toBe(404)
    expect((await play(token, "dara", path)).status).toBe(404)
  }
  expect((await play(token, a, orchard)).status).toBe(200)
  const receipt = await (await play(token, a)).json()
  expect(receipt).toMatchObject({ earnedXp: 35 })
  expect((await play(token, b, unlocked)).status).toBe(409)
  expect((await play(token, a, unlocked)).status).toBe(200)
  expect(await (await play(token, a)).json()).toEqual(receipt)
  expect(await (await family(token)).json()).toMatchObject({
    children: [
      { id: a, xp: 35 },
      { id: b, xp: 0 },
    ],
  })
  expect(await (await play(token, b)).json()).toMatchObject({ earnedXp: 35 })
  expect((await edit(token, a, { grade: 4 })).status).toBe(204)
  expect((await play(token, a, orchard)).status).toBe(404)
  expect(await (await family(token)).json()).toMatchObject({
    children: [
      { id: a, grade: 4, xp: 35 },
      { id: b, xp: 35 },
    ],
  })
  expect((await edit(token, a, { grade: 3 })).status).toBe(204)
  expect((await play(token, a, unlocked)).status).toBe(200)
})

function withdraw(token: string, id: string, code: string, confirm = true) {
  return request("/family/children/" + id + "/withdraw-consent", { code, confirm }, token)
}

it("withdraws consent for one child across grades, keeping sibling progress and the parent account", async () => {
  const token = await parent()
  const a = await addChild(token)
  const b = await addChild(token)
  expect((await play(token, a)).status).toBe(200)
  expect((await play(token, b)).status).toBe(200)
  expect((await edit(token, a, { grade: 4 })).status).toBe(204)
  const base = "/family/children/" + a
  expect((await request(base + "/purchases", { item: "bow", price: 10 }, token)).status).toBe(200)
  const outsider = await parent("second@example.test")
  const otherCode = await confirmationCode(outsider, "second@example.test")
  expect((await withdraw(outsider, a, otherCode)).status).toBe(404)
  expect((await withdraw(token, a, pin)).status).toBe(403)
  const code = await confirmationCode(token)
  expect((await withdraw(token, a, code, false)).status).toBe(400)
  expect((await withdraw(token, a, code)).status).toBe(204)
  expect((await request(base + "/rewards", undefined, token)).status).toBe(404)
  expect((await play(token, a)).status).toBe(404)
  expect((await edit(token, a, { grade: 3 })).status).toBe(404)
  expect((await withdraw(token, b, code)).status).toBe(403)
  expect(await (await family(token)).json()).toMatchObject({ children: [{ id: b, xp: 35 }] })
  expect((await play(token, b, unlocked)).status).toBe(200)
  const prior = await (
    await request("/auth/session", undefined, token)
  ).json<{ parentId: string }>()
  expect((await withdraw(token, b, await confirmationCode(token))).status).toBe(204)
  expect((await family(token)).status).toBe(401)
  const back = await signIn()
  expect(await (await request("/auth/session", undefined, back)).json()).toMatchObject({
    parentId: prior.parentId,
  })
  expect(await (await family(back)).json()).toEqual({ pinSet: true, children: [] })
  const fresh = await addChild(back)
  expect([a, b]).not.toContain(fresh)
  expect((await play(back, fresh, unlocked)).status).toBe(409)
})

it("requires explicit confirmation to erase one family, revoke every device and invalidate outstanding sign-in codes", async () => {
  const token = await parent()
  const second = await signIn()
  const id = await addChild(token)
  await addChild(token)
  expect((await play(token, id)).status).toBe(200)
  const other = await parent("other@example.test")
  const otherId = await addChild(other)
  const pending = await signInCode(email)
  const remove = (body: unknown) => request("/family/delete", body, token)
  expect((await remove({ confirm: true, code: pending })).status).toBe(403)
  const code = await confirmationCode(token)
  expect((await remove({ code })).status).toBe(400)
  expect((await remove({ code, confirm: false })).status).toBe(400)
  expect((await remove({ code, confirm: true, parentId: "other" })).status).toBe(400)
  expect((await play(second, id, unlocked)).status).toBe(200)
  expect((await remove({ code, confirm: true })).status).toBe(204)
  expect((await family(token)).status).toBe(401)
  expect((await play(second, id)).status).toBe(401)
  expect((await request("/auth/sign-in", { email, code: pending })).status).toBe(401)
  expect(await (await family(other)).json()).toMatchObject({ children: [{ id: otherId }] })
  const fresh = await signIn()
  expect(await (await family(fresh)).json()).toEqual({ pinSet: false, children: [] })
  expect((await play(fresh, id, orchard)).status).toBe(404)
})

it("requires a session for every family action and sends confirmations only to the session owner", async () => {
  const id = "any-child"
  const payload = { ...child, pin, consent: true }
  const destroy = { code: "123456", confirm: true }
  const token = await signIn()
  using mail = vi.spyOn(console, "info").mockImplementation(() => {})
  const denied = await Promise.all([
    request("/family"),
    request("/family/pin", { pin }),
    request("/family/children", payload),
    request("/family/children/" + id, { pin, grade: 2 }, undefined, "PATCH"),
    request("/family/children/" + id + "/withdraw-consent", destroy),
    request("/family/delete", destroy),
    request("/auth/confirmation-code", {}),
    request("/auth/sign-out", {}),
  ])
  for (const response of denied) expect(response.status).toBe(401)
  expect(
    (await request("/auth/confirmation-code", { email: "other@example.test" }, token)).status,
  ).toBe(400)
  expect(mail).not.toHaveBeenCalled()
})

it("documents the family and child headers, consent, PIN format and rate limits in OpenAPI", async () => {
  const spec = await (
    await request("/openapi.json")
  ).json<{ paths: Record<string, Record<string, unknown>> }>()
  const security = [{ bearer: [] }]
  const childHeader = { name: "x-child-id", in: "header", required: true }
  expect(spec.paths).toMatchObject({
    "/auth/code": { post: { responses: { "204": {}, "429": {} } } },
    "/auth/sign-in": { post: { responses: { "200": {}, "401": {} } } },
    "/auth/session": { get: { security } },
    "/auth/confirmation-code": { post: { security } },
    "/auth/sign-out": { post: { security } },
    "/family": { get: { security } },
    "/family/pin": { post: { security } },
    "/family/pin/verify": { post: { security, responses: { "204": {}, "403": {}, "429": {} } } },
    "/family/children": {
      post: {
        security,
        responses: { "201": {}, "403": {}, "429": {} },
        requestBody: {
          content: {
            "application/json": {
              schema: {
                required: expect.arrayContaining(["consent", "pin", "grade", "name", "avatar"]),
                properties: { pin: { pattern: "^[0-9]{6}$" } },
              },
            },
          },
        },
      },
    },
    "/family/children/{childId}": { patch: { security } },
    "/family/children/{childId}/withdraw-consent": { post: { security } },
    "/family/delete": { post: { security } },
    "/paths/{pathId}/levels/{levelId}": {
      get: { security, parameters: expect.arrayContaining([expect.objectContaining(childHeader)]) },
    },
    "/quiz/submissions": {
      post: {
        security,
        parameters: expect.arrayContaining([expect.objectContaining(childHeader)]),
      },
    },
  })
})

it("verifies the parent PIN without editing a profile and shares the attempt limit with edits", async () => {
  const token = await parent()
  const verify = (pin: string, bearer?: string) => request("/family/pin/verify", { pin }, bearer)
  expect((await verify(pin)).status).toBe(401)
  expect((await verify("123", token)).status).toBe(400)
  expect((await verify(pin, token)).status).toBe(204)
  for (let i = 0; i < 5; i++) expect((await verify("111111", token)).status).toBe(403)
  expect((await create(token, { ...child, pin, consent: true })).status).toBe(429)
  expect(await (await family(token)).json()).toEqual({ pinSet: true, children: [] })
})
