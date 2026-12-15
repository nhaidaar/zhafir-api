import { randomBytes } from "node:crypto"
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        bindings: { LOCAL_AUTH: "1", BETTER_AUTH_SECRET: randomBytes(32).toString("hex") },
      },
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    provide: {
      migrations: await readD1Migrations("migrations"),
    },
  },
})
