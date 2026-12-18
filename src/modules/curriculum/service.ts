import { illustrationKey, decimal, integer, decodeCatalog, type Catalog } from "./schema"
import { Effect } from "effect"
import * as data from "./data"
import { InvalidCatalog, PublicationConflict } from "./error"

function unique(values: readonly string[], label: string) {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) throw new InvalidCatalog({ message: label + " repeats " + value })
    seen.add(value)
  }
  return seen
}

export function readCatalog(input: unknown) {
  const catalog = decodeCatalog(input)
  const subjects = unique(
    catalog.subjects.map((s) => s.id),
    "subjects",
  )
  const levels = unique(
    catalog.levels.map((l) => l.id),
    "levels",
  )
  const used = new Set<string>()
  const paths: string[] = []
  for (const path of catalog.paths) {
    if (!subjects.has(path.subjectId))
      throw new InvalidCatalog({ message: path.id + ": unknown subject " + path.subjectId })
    for (const grade of path.grades) {
      if (path.phase !== "ABC"[Math.floor((grade - 1) / 2)])
        throw new InvalidCatalog({ message: path.id + ": wrong phase for grade " + grade })
      paths.push(grade + "/" + path.id)
    }
    unique(
      path.levels.map((l) => l.id),
      path.id,
    )
    for (const { id } of path.levels) {
      if (!levels.has(id)) throw new InvalidCatalog({ message: path.id + ": missing level " + id })
      used.add(id)
    }
  }
  unique(paths, "grade paths")
  for (const level of catalog.levels) {
    if (!used.has(level.id))
      throw new InvalidCatalog({ message: level.id + ": missing from all paths" })
    const { lesson, quiz } = level
    if (lesson.artwork.filter((key) => illustrationKey.test(key)).length > 4)
      throw new InvalidCatalog({ message: level.id + " exceeds four uploaded illustrations" })
    const count = quiz.count ?? quiz.questions.length
    if (count > quiz.questions.length || count > 100)
      throw new InvalidCatalog({ message: level.id + ": invalid quiz count" })
    unique(
      quiz.questions.map((q) => q.id),
      level.id + " quiz",
    )
    for (const question of quiz.questions) validateQuestion(level.id, question)
    for (const [i, step] of [lesson, ...(lesson.followUps ?? [])].entries()) {
      const label = level.id + " practice " + (i + 1)
      unique(step.choices, label)
      if (step.correctIndex >= step.choices.length)
        throw new InvalidCatalog({ message: label + ": correctIndex outside choices" })
      if (step.groups && !lesson.perGroup)
        throw new InvalidCatalog({ message: label + ": missing perGroup" })
    }
  }
  return catalog
}

function validateQuestion(
  level: string,
  q: Catalog["levels"][number]["quiz"]["questions"][number],
) {
  const {
    type,
    answers,
    options = [] as readonly string[],
    images = {},
    stems = [],
    mode,
    items,
  } = q
  const label = level + " question " + q.id
  unique(answers, label)
  unique(options, label)
  unique(stems, label)
  const validChoices = (choices: readonly string[]) =>
    choices.length >= 2 &&
    answers.every((a) => choices.includes(a)) &&
    (type === "multiple_choice" || answers.length === 1)
  function valid() {
    if (mode !== undefined && type !== "fill_blank") return false
    if (q.items !== undefined && type !== "counting") return false
    if (q.images !== undefined && type !== "counting" && type !== "image_choice") return false
    if (q.stems !== undefined && type !== "matching") return false
    if (
      q.options !== undefined &&
      !(type === "single_choice" || type === "multiple_choice" || mode === "bank")
    )
      return false
    switch (type) {
      case "single_choice":
      case "multiple_choice":
        return validChoices(options)
      case "image_choice":
        return validChoices(Object.keys(images))
      case "true_false":
        return validChoices(["Benar", "Salah"])
      case "matching":
        return stems.length >= 2 && stems.length === answers.length
      case "ordering":
        return answers.length >= 2
      case "counting":
        return (
          items &&
          images.item &&
          answers.length === 1 &&
          Array.from({ length: items }, (_, i) => String(i + 1)).includes(answers[0])
        )
      case "fill_blank":
        switch (mode) {
          case "bank":
            return options.length >= 2 && answers.every((a) => options.includes(a))
          case "tiles":
            return (
              answers.length === 1 &&
              answers[0].length <= 30 &&
              new Set(answers[0]).size > 1 &&
              !/\s/u.test(answers[0])
            )
          case "number":
            return answers.every((a) => integer.test(a))
          case "decimal":
            return answers.every((a) => decimal.test(a))
          default:
            return true
        }
    }
  }
  if (!valid())
    throw new InvalidCatalog({ message: label + ": invalid " + type + " options or answers" })
}

export async function catalogDigest(catalog: Catalog) {
  const bytes = new TextEncoder().encode(JSON.stringify(catalog))
  const hash = await crypto.subtle.digest("SHA-256", bytes)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

export const publish = Effect.fn(function* (
  catalog: Catalog,
  action: "publish" | "seed" = "publish",
) {
  const { revision } = catalog
  const current = yield* data.latest
  if (current && action === "seed") return { status: "unchanged", revision: current.revision }
  const digest = yield* Effect.promise(() => catalogDigest(catalog))
  if (current && revision <= current.revision) {
    if (revision === current.revision && current.digest === digest)
      return { status: "unchanged", revision }
    return yield* new PublicationConflict({
      message:
        "Cannot replace revision " +
        revision +
        ". Increase revision above " +
        current.revision +
        ".",
    })
  }
  yield* data.save(catalog, digest, !current)
  return { status: "published", revision }
})
