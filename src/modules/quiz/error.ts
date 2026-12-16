import { Data } from "effect"

export class InvalidAnswers extends Data.TaggedError("InvalidAnswers") {}
export class GradeChanged extends Data.TaggedError("GradeChanged") {}
export class AttemptIdReused extends Data.TaggedError("AttemptIdReused") {}
export class QuizUnavailable extends Data.TaggedError("QuizUnavailable") {}
