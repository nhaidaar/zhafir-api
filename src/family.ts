import { pbkdf2Sync, timingSafeEqual } from "node:crypto"
import { env } from "cloudflare:workers"
import { Effect, Schema } from "effect"
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api"

import { Code, confirm, digest, FamilyAuth, limit, Parent, RateLimited } from "./auth"
import { Grade, Id } from "./content"

const Pin = Schema.String.check(Schema.isPattern(/^[0-9]{6}$/u))
const graphemes = new Intl.Segmenter("id")
const Name = Schema.Trim.check(
  Schema.isPattern(/^\p{L}[\p{L}\p{M} ]*$/u),
  Schema.makeFilter((name: string) => Array.from(graphemes.segment(name)).length <= 12),
)
const Avatar = Schema.Literals(["bird", "orange", "sprout", "earth"])
const Companion = Schema.Literals(["rubi", "bilu", "luna"])
const NewChild = Schema.Struct({
  pin: Pin,
  consent: Schema.Literal(true),
  name: Name,
  grade: Grade,
  avatar: Avatar,
  companion: Schema.optionalKey(Companion),
})
const Changes = Schema.Struct({
  pin: Pin,
  name: Schema.optionalKey(Name),
  grade: Schema.optionalKey(Grade),
  avatar: Schema.optionalKey(Avatar),
  companion: Schema.optionalKey(Companion),
}).check(Schema.makeFilter((value) => Object.keys(value).length > 1))
const Child = Schema.Struct({
  id: Id,
  name: Name,
  grade: Grade,
  avatar: Avatar,
  companion: Companion,
  consentedAt: Schema.String,
  xp: Schema.Int,
})
const Details = Schema.Struct({ pinSet: Schema.Boolean, children: Schema.Array(Child) })
const CompletedLevel = Schema.Struct({
  grade: Grade,
  pathId: Id,
  levelId: Id,
  bestXp: Schema.Int,
  bestStars: Schema.Int,
})
const Confirmation = Schema.Struct({ confirm: Schema.Literal(true), code: Code })
const gateErrors = [HttpApiError.Forbidden, RateLimited, HttpApiError.ServiceUnavailable] as const

export const family = HttpApiGroup.make("family")
  .add(
    HttpApiEndpoint.get("family", "/family", {
      success: HttpApiSchema.WithHeaders(Details, { "cache-control": Schema.String }),
      error: HttpApiError.ServiceUnavailable,
    }).annotate(OpenApi.Summary, "List siblings and their lifetime XP"),
    HttpApiEndpoint.get("progress", "/family/children/:childId/progress", {
      params: { childId: Id },
      success: HttpApiSchema.WithHeaders(Schema.Struct({ levels: Schema.Array(CompletedLevel) }), {
        "cache-control": Schema.String,
      }),
      error: [HttpApiError.NotFound, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Restore all completed levels, including zero-XP completions"),
    HttpApiEndpoint.post("pin", "/family/pin", {
      payload: Schema.Struct({ pin: Pin, code: Schema.optionalKey(Code) }),
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(
      OpenApi.Summary,
      "Set the initial PIN within five minutes of sign-in or supply an email confirmation code",
    ),
    HttpApiEndpoint.post("verifyPin", "/family/pin/verify", {
      payload: Schema.Struct({ pin: Pin }),
      success: HttpApiSchema.NoContent,
      error: gateErrors,
    }).annotate(OpenApi.Summary, "Verify the parent PIN for one visit to family settings"),
    HttpApiEndpoint.post("createChild", "/family/children", {
      payload: NewChild,
      success: Schema.Struct({ id: Id }).pipe(HttpApiSchema.status(201)),
      error: gateErrors,
    }).annotate(OpenApi.Summary, "Give parental consent and create a child profile"),
    HttpApiEndpoint.patch("editChild", "/family/children/:childId", {
      params: { childId: Id },
      payload: Changes,
      success: HttpApiSchema.NoContent,
      error: [...gateErrors, HttpApiError.NotFound],
    }).annotate(OpenApi.Summary, "Edit a child profile without resetting progress"),
    HttpApiEndpoint.post("withdrawConsent", "/family/children/:childId/withdraw-consent", {
      params: { childId: Id },
      payload: Confirmation,
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.NotFound, HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Withdraw consent and delete a child’s profile and progress"),
    HttpApiEndpoint.post("deleteAccount", "/family/delete", {
      payload: Confirmation,
      success: HttpApiSchema.NoContent,
      error: [HttpApiError.Forbidden, HttpApiError.ServiceUnavailable],
    }).annotate(OpenApi.Summary, "Permanently delete this family and revoke every session"),
  )
  .middleware(FamilyAuth)

function query<T>(run: () => Promise<T>) {
  return Effect.tryPromise({ try: run, catch: () => new HttpApiError.ServiceUnavailable() })
}

function hashPin(parentId: string, pin: string) {
  return pbkdf2Sync(digest("pin:" + pin), parentId, 600_000, 32, "sha256")
}

export function setPin(pin: string, code?: string) {
  return Effect.gen(function* () {
    const { id, signedInAt, email } = yield* Parent
    if (code) {
      yield* confirm(email, code)
      yield* query(() =>
        env.DB.batch([
          env.DB.prepare(
            `INSERT INTO families(parent_id,pin_hash) VALUES (?,?)
             ON CONFLICT(parent_id) DO UPDATE SET pin_hash=excluded.pin_hash`,
          ).bind(id, hashPin(id, pin)),
          env.DB.prepare("DELETE FROM auth_limits WHERE key=?").bind(digest("pin-attempts:" + id)),
        ]),
      )
      return
    }
    if (Date.now() - signedInAt >= 300_000) return yield* new HttpApiError.Forbidden()
    const result = yield* query(() =>
      env.DB.prepare(
        "INSERT INTO families(parent_id,pin_hash) VALUES (?,?) ON CONFLICT(parent_id) DO NOTHING",
      )
        .bind(id, hashPin(id, pin))
        .run(),
    )
    if (!result.meta.changes) return yield* new HttpApiError.Forbidden()
  })
}

export function verifyPin(pin: string) {
  return Effect.gen(function* () {
    const { id } = yield* Parent
    const key = "pin-attempts:" + id
    yield* limit(key, 5, 300)
    const verified = yield* query(async () => {
      const row = await env.DB.prepare("SELECT pin_hash FROM families WHERE parent_id=?")
        .bind(id)
        .first<{ pin_hash: number[] }>()
      if (!row || !timingSafeEqual(Uint8Array.from(row.pin_hash), hashPin(id, pin))) return false
      await env.DB.prepare("DELETE FROM auth_limits WHERE key=?").bind(digest(key)).run()
      return true
    })
    if (!verified) return yield* new HttpApiError.Forbidden()
  })
}

export const getFamily = Effect.gen(function* () {
  const { id } = yield* Parent
  const [gate, profiles] = yield* query(() =>
    env.DB.batch<typeof Child.Type>([
      env.DB.prepare("SELECT 1 FROM families WHERE parent_id=?").bind(id),
      env.DB.prepare(
        `
          SELECT id, name, grade, avatar, companion, consented_at AS consentedAt,
            COALESCE((SELECT SUM(earned_xp) FROM receipts WHERE profile_id=c.id),0) AS xp
          FROM children c WHERE parent_id=? ORDER BY c.rowid
        `,
      ).bind(id),
    ]),
  )
  return HttpApiSchema.withHeaders({
    body: { pinSet: gate!.results.length > 0, children: profiles!.results },
    headers: { "cache-control": "private, no-store" },
  })
})

export function getProgress(id: string) {
  return Effect.gen(function* () {
    const parent = yield* Parent
    const { results } = yield* query(() =>
      env.DB.prepare(
        `SELECT r.grade, r.path_id AS pathId, r.level_id AS levelId,
              MAX(r.level_xp) AS bestXp, MAX(r.stars) AS bestStars
         FROM children c LEFT JOIN receipts r ON r.profile_id=c.id
        WHERE c.id=? AND c.parent_id=?
        GROUP BY r.grade, r.path_id, r.level_id
        ORDER BY r.grade, r.path_id, r.level_id`,
      )
        .bind(id, parent.id)
        .all<typeof CompletedLevel.Type | { grade: null }>(),
    )
    if (!results.length) return yield* new HttpApiError.NotFound()
    // A child without receipts has a single null row from the left join.
    const levels = results.filter((level) => level.grade !== null)
    return HttpApiSchema.withHeaders({
      body: { levels },
      headers: { "cache-control": "private, no-store" },
    })
  })
}

export function createChild({ pin, name, grade, avatar, companion }: typeof NewChild.Type) {
  return Effect.gen(function* () {
    const parent = yield* Parent
    yield* verifyPin(pin)
    const id = crypto.randomUUID()
    yield* query(() =>
      env.DB.prepare(
        `
          INSERT INTO children (id,parent_id,name,grade,avatar,companion,consented_at)
          VALUES (?,?,?,?,?,?,?)
        `,
      )
        .bind(id, parent.id, name, grade, avatar, companion ?? "rubi", new Date().toISOString())
        .run(),
    )
    return { id }
  })
}

export function editChild(
  id: string,
  { pin, name, grade, avatar, companion }: typeof Changes.Type,
) {
  return Effect.gen(function* () {
    const parent = yield* Parent
    yield* verifyPin(pin)
    const result = yield* query(() =>
      env.DB.prepare(
        `
          UPDATE children SET name=COALESCE(?,name), grade=COALESCE(?,grade),
            avatar=COALESCE(?,avatar), companion=COALESCE(?,companion)
          WHERE id=? AND parent_id=?
        `,
      )
        .bind(name ?? null, grade ?? null, avatar ?? null, companion ?? null, id, parent.id)
        .run(),
    )
    if (!result.meta.changes) return yield* new HttpApiError.NotFound()
  })
}

export function withdrawConsent(id: string, code: string) {
  return Effect.gen(function* () {
    const parent = yield* Parent
    const child = yield* query(() =>
      env.DB.prepare("SELECT 1 FROM children WHERE id=? AND parent_id=?")
        .bind(id, parent.id)
        .first(),
    )
    if (!child) return yield* new HttpApiError.NotFound()
    yield* confirm(parent.email, code)
    const removed = yield* query(() =>
      env.DB.prepare("DELETE FROM children WHERE id=? AND parent_id=?").bind(id, parent.id).run(),
    )
    if (!removed.meta.changes) return yield* new HttpApiError.NotFound()
  })
}

export function deleteAccount(code: string) {
  return Effect.gen(function* () {
    const { id, email } = yield* Parent
    yield* confirm(email, code)
    // Better Auth email OTP records use a mailbox identifier and have no user foreign key.
    yield* query(() =>
      env.DB.batch([
        env.DB.prepare("DELETE FROM verification WHERE identifier IN (?,?)").bind(
          "sign-in-otp-" + email,
          "email-verification-otp-" + email,
        ),
        env.DB.prepare("DELETE FROM auth_limits WHERE key IN (?,?,?)").bind(
          digest("sign-in:" + email),
          digest("email-verification:" + email),
          digest("pin-attempts:" + id),
        ),
        env.DB.prepare("DELETE FROM user WHERE id=?").bind(id),
      ]),
    )
  })
}
