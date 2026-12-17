import { pbkdf2Sync, timingSafeEqual } from "node:crypto"
import { pbkdf2 } from "@noble/hashes/pbkdf2.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Context, Effect, Layer } from "effect"
import { AuthService, Parent } from "../auth/service"
import * as data from "./data"
import { ChildNotFound, FamilyUnavailable, PinRejected, PurchaseConflict } from "./error"
import type { Changes, NewChild, Purchase } from "./schema"

const prices = { bow: 10, hat: 20, crown: 30 }

const make = Effect.gen(function* () {
  const auth = yield* AuthService
  const hashPin = Effect.fn(function* (id: string, pin: string) {
    const digest = yield* auth.digest
    const password = digest("pin:" + pin)
    const iterations = 600_000
    // Hosted Workers can cap native PBKDF2. Keep existing PIN hashes compatible.
    return yield* Effect.try(() => pbkdf2Sync(password, id, iterations, 32, "sha256")).pipe(
      Effect.catch(() =>
        Effect.try({
          try: () => Buffer.from(pbkdf2(sha256, password, id, { c: iterations, dkLen: 32 })),
          catch: () => new FamilyUnavailable(),
        }),
      ),
    )
  })
  const verifyPin = Effect.fn(function* (pin: string) {
    const { id } = yield* Parent
    const key = "pin-attempts:" + id
    yield* auth.limit(key, 5, 300)
    const gate = yield* data.gate(id)
    if (!gate || !timingSafeEqual(Uint8Array.from(gate.pinHash), yield* hashPin(id, pin))) {
      return yield* new PinRejected()
    }
    yield* data.clearLimit((yield* auth.digest)(key))
  })
  const rewards = Effect.fn(function* (id: string) {
    const row = yield* data.rewards((yield* Parent).id, id)
    if (!row) return yield* new ChildNotFound()
    return { ...row, prices }
  })
  return {
    verifyPin,
    setPin: Effect.fn(function* (pin: string, code?: string) {
      const { id, email, signedInAt } = yield* Parent
      if (code) yield* auth.confirm(email, code)
      else if (Date.now() - signedInAt >= 300_000) return yield* new PinRejected()
      const resetKey = code ? (yield* auth.digest)("pin-attempts:" + id) : undefined
      if (!(yield* data.setPin(id, yield* hashPin(id, pin), resetKey)))
        return yield* new PinRejected()
    }),
    family: Effect.gen(function* () {
      const { id } = yield* Parent
      const pinSet = Boolean(yield* data.gate(id))
      const rows = yield* data.profiles(id)
      return { pinSet, children: rows.map((row) => ({ ...row, xp: Number(row.xp ?? 0) })) }
    }),
    progress: Effect.fn(function* (id: string) {
      const rows = yield* data.progress((yield* Parent).id, id)
      if (!rows.length) return yield* new ChildNotFound()
      const levels = rows.flatMap(({ grade, pathId, levelId, bestXp, bestStars }) =>
        grade === null ||
        pathId === null ||
        levelId === null ||
        bestXp === null ||
        bestStars === null
          ? []
          : [{ grade, pathId, levelId, bestXp, bestStars }],
      )
      return { levels }
    }),
    rewards,
    purchase: Effect.fn(function* (id: string, purchase: typeof Purchase.Type) {
      const parentId = (yield* Parent).id
      if (purchase.price === prices[purchase.item]) {
        yield* data.purchase(parentId, id, purchase.item, prices[purchase.item])
      }
      const result = yield* rewards(id)
      if (!result.owned.includes(purchase.item)) return yield* new PurchaseConflict()
      return result
    }),
    history: Effect.fn(function* (id: string) {
      const parentId = (yield* Parent).id
      if (!(yield* data.find(parentId, id)).length) return yield* new ChildNotFound()
      return { attempts: yield* data.history(parentId, id) }
    }),
    create: Effect.fn(function* ({ pin, name, grade, avatar, companion }: typeof NewChild.Type) {
      yield* verifyPin(pin)
      const id = crypto.randomUUID()
      yield* data.add({
        id,
        parentId: (yield* Parent).id,
        name,
        grade,
        avatar,
        companion: companion ?? "rubi",
        consentedAt: new Date().toISOString(),
      })
      return { id }
    }),
    edit: Effect.fn(function* (id: string, { pin, ...changes }: typeof Changes.Type) {
      yield* verifyPin(pin)
      const rows = yield* data.edit((yield* Parent).id, id, changes)
      if (!rows.length) return yield* new ChildNotFound()
    }),
    withdraw: Effect.fn(function* (id: string, code: string) {
      const parent = yield* Parent
      if (!(yield* data.find(parent.id, id)).length) return yield* new ChildNotFound()
      yield* auth.confirm(parent.email, code)
      if (!(yield* data.remove(parent.id, id)).length) return yield* new ChildNotFound()
    }),
    deleteAccount: Effect.fn(function* (code: string) {
      const { id, email } = yield* Parent
      yield* auth.confirm(email, code)
      const digest = yield* auth.digest
      yield* data.deleteAccount(id, email, [
        digest("sign-in:" + email),
        digest("email-verification:" + email),
        digest("pin-attempts:" + id),
      ])
    }),
  }
})

export class FamilyService extends Context.Service<FamilyService, Effect.Success<typeof make>>()(
  "FamilyService",
) {
  static readonly layer = Layer.effect(this, make)
}
