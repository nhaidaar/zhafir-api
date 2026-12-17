import { and, desc, eq, inArray, max, sql, sum } from "drizzle-orm"
import { Effect } from "effect"
import {
  children, families, limits, maps, packages, placements, purchases, receipts, users, verification,
} from "../../database/schema"
import { Database } from "../../database/service"
import { FamilyUnavailable } from "./error"

const unavailable = Effect.mapError(() => new FamilyUnavailable())
const owned = (parentId: string, id: string) =>
  and(eq(children.id, id), eq(children.parentId, parentId))

export const setPin = Effect.fn(function* (parentId: string, pinHash: Buffer, resetKey?: string) {
  const { db, batch } = yield* Database
  const insert = db.insert(families).values({ parentId, pinHash })
  if (resetKey) {
    yield* batch([
      insert.onConflictDoUpdate({ target: families.parentId, set: { pinHash } }),
      db.delete(limits).where(eq(limits.key, resetKey)),
    ]).pipe(unavailable)
    return true
  }
  const created = yield* insert
    .onConflictDoNothing()
    .returning({ id: families.parentId })
    .pipe(unavailable)
  return created.length > 0
})

export const gate = Effect.fn(function* (parentId: string) {
  const { db } = yield* Database
  const [row] = yield* db
    .select()
    .from(families)
    .where(eq(families.parentId, parentId))
    .pipe(unavailable)
  return row
})

export const clearLimit = Effect.fn(function* (key: string) {
  const { db } = yield* Database
  yield* db.delete(limits).where(eq(limits.key, key)).pipe(unavailable)
})

export const profiles = Effect.fn(function* (parentId: string) {
  const { db } = yield* Database
  return yield* db
    .select({
      id: children.id,
      name: children.name,
      grade: children.grade,
      avatar: children.avatar,
      companion: children.companion,
      consentedAt: children.consentedAt,
      xp: sum(receipts.earnedXp),
    })
    .from(children)
    .leftJoin(receipts, eq(children.id, receipts.profileId))
    .where(eq(children.parentId, parentId))
    .groupBy(children.id)
    .orderBy(children.consentedAt)
    .pipe(unavailable)
})

export const progress = Effect.fn(function* (parentId: string, id: string) {
  const { db } = yield* Database
  const { grade, pathId, levelId } = receipts
  return yield* db
    .select({
      grade,
      pathId,
      levelId,
      bestXp: max(receipts.levelXp),
      bestStars: max(receipts.stars),
    })
    .from(children)
    .leftJoin(receipts, eq(children.id, receipts.profileId))
    .where(owned(parentId, id))
    .groupBy(grade, pathId, levelId)
    .orderBy(grade, pathId, levelId)
    .pipe(unavailable)
})

export const history = Effect.fn(function* (parentId: string, id: string) {
  const { db } = yield* Database
  const { grade, revision, pathId, levelId, firstCorrect, total, stars, earnedXp } = receipts
  return yield* db
    .select({
      attemptId: receipts.attemptId,
      revision,
      pathId,
      levelId,
      grade,
      subject: sql<string>`json_extract(${maps.details}, '$.subject.name') ||
        coalesce(' · ' || json_extract(${maps.details}, '$.topic.name'), '')`,
      level: placements.position,
      title: sql<string>`json_extract(${packages.content}, '$.title')`,
      firstCorrect,
      total,
      stars,
      earnedXp,
    })
    .from(receipts)
    .innerJoin(children, eq(children.id, receipts.profileId))
    .innerJoin(maps, and(eq(maps.grade, grade), eq(maps.revision, revision), eq(maps.pathId, pathId)))
    .innerJoin(
      placements,
      and(
        eq(placements.grade, grade),
        eq(placements.revision, revision),
        eq(placements.pathId, pathId),
        eq(placements.levelId, levelId),
      ),
    )
    .innerJoin(packages, and(eq(packages.revision, revision), eq(packages.levelId, levelId)))
    .where(owned(parentId, id))
    // Offline completions can arrive out of order. Show the last receipt first.
    .orderBy(desc(sql`receipts.rowid`))
    .pipe(unavailable)
})

export const add = Effect.fn(function* (child: typeof children.$inferInsert) {
  const { db } = yield* Database
  yield* db.insert(children).values(child).pipe(unavailable)
})

type Changes = Partial<
  Pick<typeof children.$inferInsert, "grade" | "avatar" | "name" | "companion">
>

export const edit = Effect.fn(function* (parentId: string, id: string, changes: Changes) {
  const { db } = yield* Database
  return yield* db
    .update(children)
    .set(changes)
    .where(owned(parentId, id))
    .returning({ id: children.id })
    .pipe(unavailable)
})

export const find = Effect.fn(function* (parentId: string, id: string) {
  const { db } = yield* Database
  return yield* db
    .select({ id: children.id })
    .from(children)
    .where(owned(parentId, id))
    .pipe(unavailable)
})

export const remove = Effect.fn(function* (parentId: string, id: string) {
  const { db } = yield* Database
  return yield* db
    .delete(children)
    .where(owned(parentId, id))
    .returning({ id: children.id })
    .pipe(unavailable)
})

export const deleteAccount = Effect.fn(function* (id: string, email: string, keys: string[]) {
  const { db, batch } = yield* Database
  yield* batch([
    db
      .delete(verification)
      .where(
        inArray(verification.identifier, [
          "sign-in-otp-" + email,
          "email-verification-otp-" + email,
        ]),
      ),
    db.delete(limits).where(inArray(limits.key, keys)),
    db.delete(users).where(eq(users.id, id)),
  ]).pipe(unavailable)
})

const balance = sql<number>`coalesce((select sum(earned_coins) from receipts
  where profile_id = ${children.id}), 0) - coalesce((select sum(price) from purchases
  where child_id = ${children.id}), 0)`

export const rewards = Effect.fn(function* (parentId: string, id: string) {
  const { db } = yield* Database
  const [row] = yield* db.select({
    balance,
    owned: sql<string>`(select json_group_array(item order by item)
      from purchases where child_id = ${children.id})`.mapWith((value): string[] => JSON.parse(value)),
    days: sql<string>`(select json_group_array(distinct completed_day order by completed_day)
      from receipts where profile_id = ${children.id} and completed_day is not null)`.mapWith((value): number[] => JSON.parse(value)),
  }).from(children).where(owned(parentId, id)).pipe(unavailable)
  return row
})

// Check funds and spend in one statement. The primary key makes retries free.
export const purchase = Effect.fn(function* (parentId: string, id: string, item: string, price: number) {
  const { db } = yield* Database
  const sale = db
    .select({
      childId: children.id,
      item: sql`${item}`.as("item"),
      price: sql`${price}`.as("price"),
    })
    .from(children)
    .where(and(owned(parentId, id), sql`${balance} >= ${price}`))
  yield* db.insert(purchases).select(sale).onConflictDoNothing().pipe(unavailable)
})
