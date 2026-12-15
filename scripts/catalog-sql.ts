import type { Catalog } from "../src/modules/curriculum/schema"
import { catalogDigest } from "../src/modules/curriculum/service"
import { inserts } from "../src/modules/curriculum/data"

export async function catalogSql(catalog: Catalog) {
  return (
    inserts(catalog, await catalogDigest(catalog))
      .map((row) => row.inline() + ";")
      .join("\n") + "\n"
  )
}
