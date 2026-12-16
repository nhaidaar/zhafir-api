import { Data } from "effect"

export class PathNotFound extends Data.TaggedError("PathNotFound") {}
export class CatalogUnavailable extends Data.TaggedError("CatalogUnavailable") {}
