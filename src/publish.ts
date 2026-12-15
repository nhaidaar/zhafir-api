import type { Catalog } from "./content.ts"

export async function catalogDigest(catalog: Catalog) {
  const bytes = new TextEncoder().encode(JSON.stringify(catalog))
  const hash = await crypto.subtle.digest("SHA-256", bytes)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

export function publicationRows(catalog: Catalog, digest: string) {
  const { revision, subjects, paths, levels } = catalog
  const rows: { target: string; values: (string | number)[] }[] = []
  function add(target: string, ...values: (string | number)[]) {
    rows.push({ target, values })
  }
  add("publications (revision,digest)", revision, digest)
  for (const level of levels) {
    add("lesson_packages (revision,level_id,content)", revision, level.id, JSON.stringify(level))
  }

  for (const { id, subjectId, grades, levels: stops, ...metadata } of paths) {
    const order = subjects.findIndex((s) => s.id === subjectId)
    const details = JSON.stringify({
      ...metadata,
      subject: subjects[order],
      topic: metadata.topic ?? null,
    })
    for (const grade of grades) {
      add("maps (revision,grade,path_id,subject_order,details)", revision, grade, id, order, details)
      for (const [i, stop] of stops.entries()) {
        add(
          "placements (revision,grade,path_id,level_id,position,xp)",
          revision, grade, id, stop.id, i + 1, stop.xp,
        )
      }
    }
  }
  return rows
}

export async function publish(
  db: D1Database,
  catalog: Catalog,
  action: "publish" | "seed" = "publish",
) {
  const { revision } = catalog
  const digest = await catalogDigest(catalog)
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

  const writes = publicationRows(catalog, digest).map(({ target, values }) =>
    db.prepare(`INSERT INTO ${target} VALUES (${values.map(() => "?").join(",")})`).bind(...values),
  )
  if (!current) writes.push(db.prepare("INSERT INTO receipts SELECT * FROM attempts"))
  await db.batch(writes)
  return { status: "published", revision }
}
