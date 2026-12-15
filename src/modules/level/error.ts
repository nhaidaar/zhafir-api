import { Data } from "effect"

export class LevelNotFound extends Data.TaggedError("LevelNotFound") {}
export class LevelLocked extends Data.TaggedError("LevelLocked") {}
export class LevelUnavailable extends Data.TaggedError("LevelUnavailable") {}
