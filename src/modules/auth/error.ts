import { Data } from "effect"

export class AuthUnavailable extends Data.TaggedError("AuthUnavailable") {}
export class InvalidSession extends Data.TaggedError("InvalidSession") {}
export class InvalidEmail extends Data.TaggedError("InvalidEmail") {}
export class ConfirmationRejected extends Data.TaggedError("ConfirmationRejected") {}
export class TooManyRequests extends Data.TaggedError("TooManyRequests") {}
