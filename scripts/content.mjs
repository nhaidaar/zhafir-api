import { readFile } from "node:fs/promises"
import { InvalidCatalog } from "../src/modules/curriculum/error.ts"
import { readCatalog } from "../src/modules/curriculum/service.ts"

const [action, file = "content/catalog.json", ...extra] = process.argv.slice(2)
try {
  if (!["check", "publish", "seed"].includes(action) || extra.length)
    throw new InvalidCatalog({ message: "Expected check, publish or seed and an optional JSON file" })
  const catalog = readCatalog(JSON.parse(await readFile(file, "utf8")))
  let result
  if (action === "check") {
    result = {
      status: "valid",
      revision: catalog.revision,
      paths: catalog.paths.reduce((n, path) => n + path.grades.length, 0),
      placements: catalog.paths.reduce((n, path) => n + path.grades.length * path.levels.length, 0),
      levels: catalog.levels.length,
      questions: catalog.levels.reduce((n, level) => n + level.quiz.questions.length, 0),
    }
  } else {
    const { getPlatformProxy } = await import("wrangler")
    const { publish } = await import("../src/modules/curriculum/controller.ts")
    const platform = await getPlatformProxy({ configPath: "wrangler.jsonc", remoteBindings: false })
    try {
      result = await publish(platform.env.DB, catalog, action)
    } finally {
      await platform.dispose()
    }
  }
  console.log(JSON.stringify(result))
} catch (error) {
  console.error(file, error.message)
  process.exitCode = 1
}
