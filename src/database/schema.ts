import { blob, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Catalog, Level, Subject, Topic } from "../modules/curriculum/schema"

export const publications = sqliteTable("publications", {
  revision: integer().primaryKey(),
  digest: text().notNull(),
})

export const packages = sqliteTable("lesson_packages", {
  revision: integer().notNull(),
  levelId: text("level_id").notNull(),
  content: text({ mode: "json" }).$type<typeof Level.Type>().notNull(),
})

type Details = {
  phase: Catalog["paths"][number]["phase"]
  element: string
  objective: string
  subject: typeof Subject.Type
  topic: typeof Topic.Type | null
}

export const maps = sqliteTable("maps", {
  revision: integer().notNull(),
  grade: integer().notNull(),
  pathId: text("path_id").notNull(),
  subjectOrder: integer("subject_order").notNull(),
  details: text({ mode: "json" }).$type<Details>().notNull(),
})

const location = () => ({
  grade: integer().notNull(),
  pathId: text("path_id").notNull(),
  levelId: text("level_id").notNull(),
})

export const placements = sqliteTable("placements", {
  revision: integer().notNull(),
  ...location(),
  position: integer().notNull(),
  xp: integer().notNull(),
  coins: integer().notNull(),
})

const receipt = () => ({
  profileId: text("profile_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  ...location(),
  revision: integer().notNull(),
  digest: blob({ mode: "buffer" }).notNull(),
  firstCorrect: integer("first_correct").notNull(),
  total: integer().notNull(),
  stars: integer().notNull(),
  earnedXp: integer("earned_xp").notNull(),
  levelXp: integer("level_xp").notNull(),
})
export const attempts = sqliteTable("attempts", receipt())
export const receipts = sqliteTable("receipts", {
  ...receipt(),
  completedDay: integer("completed_day"),
  earnedCoins: integer("earned_coins").notNull(),
})

export const limits = sqliteTable("auth_limits", {
  key: text().primaryKey(),
  attempts: integer().notNull(),
  expiresAt: integer("expires_at").notNull(),
})
export const users = sqliteTable("user", { id: text().primaryKey() })
export const verification = sqliteTable("verification", { identifier: text().notNull() })
export const families = sqliteTable("families", {
  parentId: text("parent_id").primaryKey(),
  pinHash: blob("pin_hash", { mode: "buffer" }).notNull(),
})
export const children = sqliteTable("children", {
  id: text().primaryKey(),
  parentId: text("parent_id").notNull(),
  name: text().notNull(),
  grade: integer().notNull(),
  avatar: text().$type<"bird" | "orange" | "sprout" | "earth">().notNull(),
  companion: text().$type<"rubi" | "bilu" | "luna">().notNull(),
  consentedAt: text("consented_at").notNull(),
})

export const purchases = sqliteTable("purchases", {
  childId: text("child_id").notNull(),
  item: text().notNull(),
  price: integer().notNull(),
})
