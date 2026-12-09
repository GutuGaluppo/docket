import {
  QUIZ_SYSTEM_PROMPT,
  buildQuizMessage,
  validateQuiz,
  type QuizTopic,
  type ValidQuestion,
} from "./quiz";

/**
 * Making a quiz, with the money handled at the edges.
 *
 * The order is the point: check there is something worth asking about *before*
 * reserving anything, reserve before the model is called, and give the place
 * back on every way this can fail. Only a quiz that was validated and saved is
 * committed, so a model that returns rubbish costs the person nothing and leaves
 * no half-made session behind.
 *
 * The dependencies are passed in, so this is the same code in production and in
 * a test that has no model, no database and no clock.
 */

export type GenerateDeps<R = { id: string }> = {
  reserve: () => Promise<
    { ok: true; reservation: R } | { ok: false; reason: "disabled" | "unavailable" | "limit" }
  >;
  commit: (reservation: R) => Promise<unknown>;
  refund: (reservation: R) => Promise<unknown>;
  ask: (input: {
    system: string;
    text: string;
  }) => Promise<{ ok: true; data: unknown } | { ok: false; reason: string }>;
  persist: (
    questions: ValidQuestion[],
  ) => Promise<{ ok: true; sessionId: string; created: boolean } | { ok: false; reason: string }>;
  shuffle?: <T>(items: T[]) => T[];
};

export type GenerateResult =
  | { ok: true; sessionId: string; created: boolean }
  | {
      ok: false;
      reason:
        | "no_topics"
        | "disabled"
        | "unavailable"
        | "limit"
        | "model_unavailable"
        | "invalid_output"
        | "not_saved";
    };

export async function generateQuiz<R>(
  topics: QuizTopic[],
  deps: GenerateDeps<R>,
): Promise<GenerateResult> {
  if (topics.length === 0) return { ok: false, reason: "no_topics" };

  const reserved = await deps.reserve();
  if (!reserved.ok) return { ok: false, reason: reserved.reason };
  const { reservation } = reserved;

  try {
    const answer = await deps.ask({
      system: QUIZ_SYSTEM_PROMPT,
      text: buildQuizMessage(topics),
    });
    if (!answer.ok) {
      await deps.refund(reservation);
      return { ok: false, reason: "model_unavailable" };
    }

    const checked = validateQuiz(answer.data, topics, deps.shuffle);
    if (!checked.ok) {
      await deps.refund(reservation);
      return { ok: false, reason: "invalid_output" };
    }

    const saved = await deps.persist(checked.questions);
    if (!saved.ok) {
      await deps.refund(reservation);
      return { ok: false, reason: "not_saved" };
    }

    await deps.commit(reservation);
    return { ok: true, sessionId: saved.sessionId, created: saved.created };
  } catch {
    // Nothing from the request or the answer is kept: only that it failed.
    await deps.refund(reservation).catch(() => undefined);
    return { ok: false, reason: "not_saved" };
  }
}
