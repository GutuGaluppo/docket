import { z } from "zod";

/**
 * How an interview-practice session behaves, apart from where it is stored.
 *
 * The rules that matter live here so the database layer cannot get them wrong
 * in a way a test would not notice: which states can follow which, how an answer
 * is graded, and what the browser is allowed to see of a question before and
 * after it has been answered.
 */

export const SESSION_STATUSES = ["not_started", "in_progress", "completed", "expired"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

const MOVES: Record<SessionStatus, readonly SessionStatus[]> = {
  not_started: ["in_progress", "expired"],
  in_progress: ["completed", "expired"],
  // Finished and expired are final: practice already done is not reopened, and a
  // new sitting is a new session.
  completed: [],
  expired: [],
};

export function canMoveSession(from: SessionStatus, to: SessionStatus): boolean {
  return MOVES[from].includes(to);
}

/** How long an unfinished session stays open, in days. */
export const SESSION_LIFETIME_DAYS = 14;

export function sessionExpiry(from: Date): Date {
  return new Date(from.getTime() + SESSION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
}

/** A session past its expiry that was not finished reads as expired. */
export function effectiveStatus(
  session: { status: SessionStatus; expiresAt: Date },
  now: Date,
): SessionStatus {
  if (session.status === "completed" || session.status === "expired") return session.status;
  return session.expiresAt.getTime() <= now.getTime() ? "expired" : session.status;
}

/* -------------------------------------------------------------------------- */

export const QUESTION_KINDS = ["single_select", "multi_select", "true_false"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

const optionId = z.string().min(1).max(16);

export const optionsSchema = z
  .array(z.object({ id: optionId, label: z.string().min(1).max(300) }))
  .min(2)
  .max(6)
  .refine((options) => new Set(options.map((o) => o.id)).size === options.length, {
    message: "option ids must be unique",
  });
export type QuestionOptions = z.output<typeof optionsSchema>;

/** The answer key: the ids of the correct options. Server only. */
export const answerKeySchema = z.object({ correct: z.array(optionId).min(1).max(6) });
export type AnswerKey = z.output<typeof answerKeySchema>;

export const responseSchema = z.object({ selected: z.array(optionId).max(6) });
export type QuestionResponse = z.output<typeof responseSchema>;

/**
 * Whether a question is well formed as its kind: the key names only options that
 * exist, a single-select has exactly one correct option, a true/false has
 * exactly the two options with one correct, and a multi-select has at least one
 * and fewer than all (a question where every option is right tests nothing).
 */
export function questionIsValid(input: {
  kind: QuestionKind;
  options: QuestionOptions;
  key: AnswerKey;
}): boolean {
  const ids = new Set(input.options.map((o) => o.id));
  const correct = new Set(input.key.correct);
  if (correct.size !== input.key.correct.length) return false;
  for (const id of correct) if (!ids.has(id)) return false;

  switch (input.kind) {
    case "single_select":
      return correct.size === 1;
    case "true_false":
      return input.options.length === 2 && correct.size === 1;
    case "multi_select":
      return correct.size >= 1 && correct.size < input.options.length;
  }
}

export type Grade = { correct: boolean; missed: string[]; extra: string[] };

/** Exact match on the set of selected options. No partial credit, no ordering. */
export function gradeResponse(
  kind: QuestionKind,
  key: AnswerKey,
  response: QuestionResponse,
): Grade {
  const selected = new Set(response.selected);
  const correct = new Set(key.correct);
  // A single-choice question cannot be answered with several options.
  const malformed = kind !== "multi_select" && selected.size !== 1;
  const missed = [...correct].filter((id) => !selected.has(id));
  const extra = [...selected].filter((id) => !correct.has(id));
  return { correct: !malformed && missed.length === 0 && extra.length === 0, missed, extra };
}

/** Whether every selected id is an option the question has. */
export function responseFitsOptions(options: QuestionOptions, response: QuestionResponse): boolean {
  const ids = new Set(options.map((o) => o.id));
  return response.selected.every((id) => ids.has(id));
}

/* -------------------------------------------------------------------------- */

/** What the browser is shown of a question before it is answered. No key, no explanation. */
export type ClientQuestion = {
  id: string;
  position: number;
  kind: QuestionKind;
  prompt: string;
  options: QuestionOptions;
  answered: boolean;
};

/** What comes back once, after an answer: the key and the explanation, finally. */
export type Feedback = {
  correct: boolean;
  correctOptionIds: string[];
  explanation: string;
};

export type Progress = { total: number; answered: number; next: number | null; done: boolean };

export function progressOf(total: number, answeredPositions: readonly number[]): Progress {
  const answered = new Set(answeredPositions);
  let next: number | null = null;
  for (let position = 1; position <= total; position++) {
    if (!answered.has(position)) {
      next = position;
      break;
    }
  }
  return { total, answered: answered.size, next, done: total > 0 && next === null };
}
