import { exports } from "cloudflare:workers"
import { beforeEach, expect, vi } from "vitest"

export const email = "parent@example.test"

export function request(
  path: string,
  body?: unknown,
  token?: string,
  method = body === undefined ? "GET" : "POST",
) {
  return exports.default.fetch("https://zhafir.test" + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
  })
}

export async function signInCode(address: string) {
  using mail = vi.spyOn(console, "info").mockImplementation(() => {})
  const sent = await request("/auth/code", { email: address })
  expect(sent.status).toBe(204)
  expect(await sent.text()).toBe("")
  expect(mail).toHaveBeenCalledWith(
    "[local email]",
    address,
    "sign-in",
    expect.stringMatching(/^\d{6}$/),
  )
  return mail.mock.calls.at(-1)![3] as string
}

export async function signIn(address = email) {
  const code = await signInCode(address)
  const login = await request("/auth/sign-in", { email: address, code })
  expect(login.status).toBe(200)
  return (await login.json<{ token: string }>()).token
}

export const pin = "036532"
export const child = { name: "Dara", grade: 3, avatar: "bird", companion: "bilu" }
export const create = (token: string, body: unknown) => request("/family/children", body, token)
export async function parent(address = email) {
  const token = await signIn(address)
  expect((await request("/family/pin", { pin }, token)).status).toBe(204)
  return token
}
export async function addChild(token: string, values: object = {}) {
  const result = await create(token, { ...child, consent: true, pin, ...values })
  expect(result.status).toBe(201)
  return (await result.json<{ id: string }>()).id
}

// Concurrent requests in a test must use the same child and family.
export type Learner = number | "sibling"
export const gradeFor = (learner: Learner) => (learner === "sibling" ? 3 : learner)
let session: Promise<string> | undefined
const ids = new Map<Learner, Promise<string>>()
beforeEach(() => {
  session = undefined
  ids.clear()
})

export async function learnerHeaders(learner: Learner = 3) {
  const token = await (session ??= parent())
  let id = ids.get(learner)
  if (!id) {
    id = addChild(token, { grade: gradeFor(learner) })
    ids.set(learner, id)
  }
  return { authorization: "Bearer " + token, "x-child-id": await id }
}
