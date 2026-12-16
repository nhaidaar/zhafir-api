import { HttpApiMiddleware } from "effect/http-api"
import { authentication, sessions } from "./modules/auth/http"
import { family } from "./modules/family/http"
import { downloads } from "./modules/level/http"
import { quizzes } from "./modules/quiz/http"
import { catalogApi } from "./modules/catalog/http"

export const api = catalogApi
  .add(authentication, sessions, family, downloads, quizzes)
  .middleware(HttpApiMiddleware.ProblemDetails)
