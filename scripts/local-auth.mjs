import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { parseEnv } from "node:util"

const file = existsSync(".dev.vars") || !existsSync(".env") ? ".dev.vars" : ".env"
if (!existsSync(file)) {
  writeFileSync(file, "BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex") + "\n", {
    flag: "wx",
    mode: 0o600,
  })
} else if ((parseEnv(readFileSync(file, "utf8")).BETTER_AUTH_SECRET?.length ?? 0) < 32) {
  console.error("Add a random BETTER_AUTH_SECRET of at least 32 characters to " + file)
  process.exitCode = 1
}
