import type { Catalog } from "../src/content"
import { catalogDigest, publicationRows } from "../src/publish"

// D1 file imports take SQL text, unlike the bound parameters used by local publication.
function literal(value: number | string) {
  return typeof value === "number" ? String(value) : "'" + value.replaceAll("'", "''") + "'"
}

export async function catalogSql(catalog: Catalog) {
  const rows = publicationRows(catalog, await catalogDigest(catalog))
  return rows.map(({ target, values }) =>
    `INSERT INTO ${target} VALUES (${values.map(literal).join(",")});`
  ).join("\n") + "\n"
}
