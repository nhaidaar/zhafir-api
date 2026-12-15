import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import { catalogSql } from "./scripts/catalog-sql";
import { readCatalog } from "./src/modules/curriculum/service";

export default Alchemy.Stack(
  "Zhafir",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const stage = Schema.decodeUnknownSync(Schema.Literals(["staging", "production"]))(
      yield* Alchemy.Stage,
    );
    const bucket = yield* Cloudflare.R2.Bucket("Bucket", {
      name: `zhafir-bucket-${stage}`,
    });
    if (stage === "staging") {
      const fs = yield* FileSystem.FileSystem;
      const source = yield* fs.readFileString("content/catalog.json").pipe(Effect.orDie);
      const catalog = readCatalog(JSON.parse(source));
      const sql = yield* Effect.promise(() => catalogSql(catalog));
      const seed = ".alchemy/catalog.sql";
      yield* fs.makeDirectory(".alchemy", { recursive: true }).pipe(Effect.orDie);
      yield* fs.writeFileString(seed, sql).pipe(Effect.orDie);

      const db = yield* Cloudflare.D1.Database("Database", {
        name: "zhafir-db-staging",
        migrations: "./migrations",
        importFiles: [seed],
      });
      yield* Cloudflare.Worker("Api", {
        name: "zhafir-api-staging",
        main: "./src/staging.ts",
        compatibility: { date: "2026-12-01", flags: ["nodejs_compat"] },
        workersDev: false,
        domain: "api.zhafir-staging.naufal.work",
        env: { DB: db },
      });
    }
    return {
      bucketName: bucket.bucketName,
    };
  }),
);
