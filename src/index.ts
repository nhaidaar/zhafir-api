import { env } from "cloudflare:workers"
import { createWorker } from "./worker"

export default createWorker(env)
