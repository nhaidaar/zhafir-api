import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: { bindings: { LOCAL_DEMO: "1" } },
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  test: {
    provide: {
      migrations: [
        ...(await readD1Migrations("migrations")),
        ...(await readD1Migrations("fixtures")),
      ],
    },
  },
})
