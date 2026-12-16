import { Data } from "effect"

export class ChildNotFound extends Data.TaggedError("ChildNotFound") {}
export class PinRejected extends Data.TaggedError("PinRejected") {}
export class FamilyUnavailable extends Data.TaggedError("FamilyUnavailable") {}
