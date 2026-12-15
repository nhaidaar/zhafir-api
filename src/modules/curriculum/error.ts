import { Data } from "effect"

export class InvalidCatalog extends Data.TaggedError("InvalidCatalog")<{ message: string }> {}
export class PublicationConflict extends Data.TaggedError("PublicationConflict")<{
  message: string
}> {}
export class PublicationUnavailable extends Data.TaggedError("PublicationUnavailable") {}
