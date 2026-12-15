import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "Zhafir",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    if (stage !== "staging" && stage !== "production") {
      throw new Error("Choose --stage staging or --stage production");
    }
    const bucket = yield* Cloudflare.R2.Bucket("Bucket", {
      name: `zhafir-bucket-${stage}`,
    });
    return {
      bucketName: bucket.bucketName,
    };
  }),
);
