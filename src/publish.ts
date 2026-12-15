import type { Catalog } from "./content.ts"

export async function publish(
  db: D1Database,
  catalog: Catalog,
  action: "publish" | "seed" = "publish",
) {
  const { revision, subjects, paths, levels } = catalog
  const bytes = new TextEncoder().encode(JSON.stringify(catalog))
  const hash = await crypto.subtle.digest("SHA-256", bytes)
  const digest = btoa(String.fromCharCode(...new Uint8Array(hash)))
  const current = await db
    .prepare("SELECT revision, digest FROM publications ORDER BY revision DESC LIMIT 1")
    .first<{ revision: number; digest: string }>()
  if (current && action === "seed") return { status: "unchanged", revision: current.revision }
  if (current && revision <= current.revision) {
    if (revision === current.revision && current.digest === digest) {
      return { status: "unchanged", revision }
    }
    throw new Error(
      "Cannot replace revision " + revision + ". Increase revision above " + current.revision + ".",
    )
  }

  const writes = [
    db.prepare("INSERT INTO publications (revision,digest) VALUES (?,?)").bind(revision, digest),
  ]
  const packageRow = db.prepare(
    "INSERT INTO lesson_packages (revision,level_id,content) VALUES (?,?,?)",
  )
  for (const level of levels) {
    writes.push(packageRow.bind(revision, level.id, JSON.stringify(level)))
  }

  const map = db.prepare(
    "INSERT INTO maps (revision,grade,path_id,subject_order,details) VALUES (?,?,?,?,?)",
  )
  const placement = db.prepare(
    "INSERT INTO placements (revision,grade,path_id,level_id,position,xp) VALUES (?,?,?,?,?,?)",
  )
  for (const { id, subjectId, grades, levels: stops, ...metadata } of paths) {
    const order = subjects.findIndex((s) => s.id === subjectId)
    const details = JSON.stringify({
      ...metadata,
      subject: subjects[order],
      topic: metadata.topic ?? null,
    })
    for (const grade of grades) {
      writes.push(map.bind(revision, grade, id, order, details))
      for (const [i, stop] of stops.entries()) {
        writes.push(placement.bind(revision, grade, id, stop.id, i + 1, stop.xp))
      }
    }
  }
  if (!current) writes.push(db.prepare("INSERT INTO receipts SELECT * FROM attempts"))
  await db.batch(writes)
  return { status: "published", revision }
}
