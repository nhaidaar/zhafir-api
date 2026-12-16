import { Effect, Redacted } from "effect"
import type { resendConfig } from "../../config"
import { AuthUnavailable } from "./error"

export function deliverCode(
  config: Effect.Success<typeof resendConfig>,
  email: string,
  type: "sign-in" | "email-verification",
  code: string,
) {
  const subject = type === "sign-in" ? "Kode masuk Zhafir" : "Kode konfirmasi Zhafir"
  const text = [
    subject,
    code,
    "Kode ini berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.",
    "Abaikan email ini jika Anda tidak meminta kode.",
  ].join("\n\n")
  return Effect.tryPromise({
    try: async () => {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: "Bearer " + Redacted.value(config.RESEND_API_KEY),
          "content-type": "application/json",
          "user-agent": "zhafir-api",
        },
        body: JSON.stringify({ from: config.RESEND_FROM, to: [email], subject, text }),
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw new AuthUnavailable()
      const result = await response.json<{ id?: unknown }>()
      if (typeof result.id !== "string" || !result.id) throw new AuthUnavailable()
    },
    catch: () => new AuthUnavailable(),
  })
}
