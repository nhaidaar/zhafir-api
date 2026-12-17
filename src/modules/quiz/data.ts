import { and, eq, gt, max, notExists, sql } from "drizzle-orm"
import { Effect } from "effect"
import { children, receipts } from "../../database/schema"
import { Database } from "../../database/service"
import { QuizUnavailable } from "./error"

type Attempt = Omit<typeof receipts.$inferInsert, "earnedXp" | "levelXp" | "earnedCoins">
const unavailable = Effect.mapError(() => new QuizUnavailable())

export const best = Effect.fn(function* (attempt: Attempt) {
  const { db } = yield* Database
  const [row] = yield* db
    .select({ xp: max(receipts.levelXp) })
    .from(receipts)
    .where(sameLevel(attempt))
    .pipe(unavailable)
  return row?.xp ?? 0
})

function sameLevel({ profileId, grade, pathId, levelId }: Attempt) {
  return and(
    eq(receipts.profileId, profileId),
    eq(receipts.grade, grade),
    eq(receipts.pathId, pathId),
    eq(receipts.levelId, levelId),
  )
}

export const record = Effect.fn(function* (attempt: Attempt, previous: number, earned: number, coins: number) {
  const { db } = yield* Database
  const {
    profileId,
    grade,
    pathId,
    levelId,
    attemptId,
    revision,
    digest,
    firstCorrect,
    total,
    stars,
  } = attempt
  // Recheck the child and highest XP in the insert itself. A concurrent improvement
  // invalidates this calculation and the service retries with the new total.
  const improved = db
    .select({ xp: receipts.levelXp })
    .from(receipts)
    .where(and(sameLevel(attempt), gt(receipts.levelXp, previous)))
  const first = notExists(db.select({ id: receipts.attemptId }).from(receipts).where(sameLevel(attempt)))
  const candidate = db
    .select({
      profileId: children.id,
      attemptId: sql`${attemptId}`.as("attemptId"),
      grade: children.grade,
      pathId: sql`${pathId}`.as("pathId"),
      levelId: sql`${levelId}`.as("levelId"),
      revision: sql`${revision}`.as("revision"),
      digest: sql`${digest}`.as("digest"),
      firstCorrect: sql`${firstCorrect}`.as("firstCorrect"),
      total: sql`${total}`.as("total"),
      stars: sql`${stars}`.as("stars"),
      earnedXp: sql`${earned}`.as("earnedXp"),
      levelXp: sql`${previous + earned}`.as("levelXp"),
      completedDay: sql`${attempt.completedDay ?? null}`.as("completedDay"),
      earnedCoins: sql`case when ${first} then ${coins} else 0 end`.as("earnedCoins"),
    })
    .from(children)
    .where(and(eq(children.id, profileId), eq(children.grade, grade), notExists(improved)))
  yield* db.insert(receipts).select(candidate).onConflictDoNothing().pipe(unavailable)
  const [row] = yield* db
    .select({
      child: children.id,
      receipt: receipts,
    })
    .from(children)
    .leftJoin(receipts, and(eq(children.id, receipts.profileId), eq(receipts.attemptId, attemptId)))
    .where(and(eq(children.id, profileId), eq(children.grade, grade)))
    .pipe(unavailable)
  return row
})
