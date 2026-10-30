import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import {
  answerKeySchema,
  effectiveStatus,
  gradeResponse,
  optionsSchema,
  progressOf,
  questionIsValid,
  responseFitsOptions,
  responseSchema,
  sessionExpiry,
  type ClientQuestion,
  type Feedback,
  type Progress,
  type QuestionKind,
  type SessionStatus,
} from "@/lib/interview/session";
import { db } from "@/server/db";
import {
  applications,
  interviewAnswers,
  interviewPlans,
  interviewQuestions,
  interviewSessions,
} from "@/server/db/schema";
import type { Scope } from "@/server/db/queries/scope";

/**
 * Interview practice, stored.
 *
 * Two rules run through every function here. Everything is read and written
 * through the caller's scope, including the rows that hang off a session, so a
 * guessed id gets nothing. And the answer key never leaves this module towards a
 * browser: `getSessionForClient` does not select it, and the explanation and the
 * correct options come back only inside the feedback for a question the person
 * has already answered.
 */

export type PlanRecord = {
  id: string;
  applicationId: string;
  resumeFingerprint: string;
  jobFingerprint: string;
  status: string;
  createdAt: Date;
};

export async function createPlan(
  scope: Scope,
  input: {
    applicationId: string;
    resumeFingerprint: string;
    jobFingerprint: string;
    content: Record<string, unknown>;
  },
): Promise<PlanRecord | null> {
  const [owned] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(scope.owned(applications.userId, eq(applications.id, input.applicationId)))
    .limit(1);
  if (!owned) return null;

  const [row] = await db
    .insert(interviewPlans)
    .values({
      userId: scope.userId,
      applicationId: input.applicationId,
      resumeFingerprint: input.resumeFingerprint,
      jobFingerprint: input.jobFingerprint,
      content: input.content,
    })
    .returning({
      id: interviewPlans.id,
      applicationId: interviewPlans.applicationId,
      resumeFingerprint: interviewPlans.resumeFingerprint,
      jobFingerprint: interviewPlans.jobFingerprint,
      status: interviewPlans.status,
      createdAt: interviewPlans.createdAt,
    });
  return row ?? null;
}

export async function getLatestPlan(
  scope: Scope,
  applicationId: string,
): Promise<PlanRecord | null> {
  const [row] = await db
    .select({
      id: interviewPlans.id,
      applicationId: interviewPlans.applicationId,
      resumeFingerprint: interviewPlans.resumeFingerprint,
      jobFingerprint: interviewPlans.jobFingerprint,
      status: interviewPlans.status,
      createdAt: interviewPlans.createdAt,
    })
    .from(interviewPlans)
    .where(scope.owned(interviewPlans.userId, eq(interviewPlans.applicationId, applicationId)))
    .orderBy(desc(interviewPlans.createdAt))
    .limit(1);
  return row ?? null;
}

/** A plan whose CV or advert changed. Kept, not deleted: what was practised stays true. */
export async function markPlanStale(scope: Scope, planId: string): Promise<boolean> {
  const updated = await db
    .update(interviewPlans)
    .set({ status: "stale" })
    .where(scope.owned(interviewPlans.userId, eq(interviewPlans.id, planId)))
    .returning({ id: interviewPlans.id });
  return updated.length > 0;
}

/* -------------------------------------------------------------------------- */

/** The session an idempotency key already made, if any. Checked before anything is spent. */
export async function findSessionByKey(
  scope: Scope,
  idempotencyKey: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: interviewSessions.id })
    .from(interviewSessions)
    .where(
      scope.owned(interviewSessions.userId, eq(interviewSessions.idempotencyKey, idempotencyKey)),
    )
    .limit(1);
  return row?.id ?? null;
}

export type NewQuestion = {
  kind: QuestionKind;
  requirementRef?: string | null;
  prompt: string;
  options: unknown;
  answerKey: unknown;
  explanation: string;
};

export type CreateSessionResult =
  | { ok: true; sessionId: string; created: boolean }
  | { ok: false; reason: "plan_not_found" | "invalid_question" | "empty" };

/**
 * A quiz, made whole or not at all. Every question is validated before anything
 * is written, and the session and its questions go in as one batch, so a failure
 * part way leaves nothing behind. The same idempotency key returns the session
 * that key already made.
 */
export async function createQuizSession(
  scope: Scope,
  input: { planId: string; idempotencyKey: string; questions: NewQuestion[] },
): Promise<CreateSessionResult> {
  const [plan] = await db
    .select({ id: interviewPlans.id })
    .from(interviewPlans)
    .where(scope.owned(interviewPlans.userId, eq(interviewPlans.id, input.planId)))
    .limit(1);
  if (!plan) return { ok: false, reason: "plan_not_found" };

  const [existing] = await db
    .select({ id: interviewSessions.id })
    .from(interviewSessions)
    .where(
      scope.owned(
        interviewSessions.userId,
        eq(interviewSessions.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);
  if (existing) return { ok: true, sessionId: existing.id, created: false };

  if (input.questions.length === 0) return { ok: false, reason: "empty" };
  const checked = [];
  for (const question of input.questions) {
    const options = optionsSchema.safeParse(question.options);
    const key = answerKeySchema.safeParse(question.answerKey);
    if (
      !options.success ||
      !key.success ||
      !question.prompt.trim() ||
      !question.explanation.trim() ||
      !questionIsValid({ kind: question.kind, options: options.data, key: key.data })
    ) {
      return { ok: false, reason: "invalid_question" };
    }
    checked.push({ question, options: options.data, key: key.data });
  }

  const sessionId = crypto.randomUUID();
  try {
    await db.batch([
      db.insert(interviewSessions).values({
        id: sessionId,
        planId: input.planId,
        userId: scope.userId,
        mode: "quiz",
        idempotencyKey: input.idempotencyKey,
        expiresAt: sessionExpiry(new Date()),
      }),
      db.insert(interviewQuestions).values(
        checked.map((c, index) => ({
          sessionId,
          userId: scope.userId,
          position: index + 1,
          kind: c.question.kind,
          requirementRef: c.question.requirementRef ?? null,
          prompt: c.question.prompt,
          options: c.options,
          answerKey: c.key,
          explanation: c.question.explanation,
        })),
      ),
    ]);
  } catch {
    // A concurrent request with the same key won the unique index; return its session.
    const [winner] = await db
      .select({ id: interviewSessions.id })
      .from(interviewSessions)
      .where(
        scope.owned(
          interviewSessions.userId,
          eq(interviewSessions.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (winner) return { ok: true, sessionId: winner.id, created: false };
    throw new Error("The quiz could not be saved.");
  }
  return { ok: true, sessionId, created: true };
}

export type ClientSession = {
  id: string;
  planId: string;
  status: SessionStatus;
  questions: ClientQuestion[];
  /** Feedback for the questions already answered, and only those. */
  feedback: Record<string, Feedback>;
  progress: Progress;
};

/** The session as the browser may see it. The answer key is not selected, ever. */
export async function getSessionForClient(
  scope: Scope,
  sessionId: string,
  now: Date = new Date(),
): Promise<ClientSession | null> {
  const [session] = await db
    .select({
      id: interviewSessions.id,
      planId: interviewSessions.planId,
      status: interviewSessions.status,
      expiresAt: interviewSessions.expiresAt,
    })
    .from(interviewSessions)
    .where(scope.owned(interviewSessions.userId, eq(interviewSessions.id, sessionId)))
    .limit(1);
  if (!session) return null;

  const questions = await db
    .select({
      id: interviewQuestions.id,
      position: interviewQuestions.position,
      kind: interviewQuestions.kind,
      prompt: interviewQuestions.prompt,
      options: interviewQuestions.options,
    })
    .from(interviewQuestions)
    .where(scope.owned(interviewQuestions.userId, eq(interviewQuestions.sessionId, sessionId)))
    .orderBy(asc(interviewQuestions.position));

  // Only the answered ones come back with their key and explanation.
  const answered = await db
    .select({
      questionId: interviewAnswers.questionId,
      response: interviewAnswers.response,
      answerKey: interviewQuestions.answerKey,
      explanation: interviewQuestions.explanation,
      kind: interviewQuestions.kind,
    })
    .from(interviewAnswers)
    .innerJoin(interviewQuestions, eq(interviewQuestions.id, interviewAnswers.questionId))
    .where(scope.owned(interviewAnswers.userId, eq(interviewQuestions.sessionId, sessionId)));

  const feedback: Record<string, Feedback> = {};
  for (const row of answered) {
    const key = answerKeySchema.safeParse(row.answerKey);
    const response = responseSchema.safeParse(row.response);
    if (!key.success || !response.success) continue;
    feedback[row.questionId] = {
      correct: gradeResponse(row.kind as QuestionKind, key.data, response.data).correct,
      correctOptionIds: key.data.correct,
      explanation: row.explanation ?? "",
    };
  }

  const clientQuestions: ClientQuestion[] = [];
  for (const q of questions) {
    const options = optionsSchema.safeParse(q.options);
    if (!options.success) continue;
    clientQuestions.push({
      id: q.id,
      position: q.position,
      kind: q.kind as QuestionKind,
      prompt: q.prompt,
      options: options.data,
      answered: q.id in feedback,
    });
  }

  return {
    id: session.id,
    planId: session.planId,
    status: effectiveStatus(
      { status: session.status as SessionStatus, expiresAt: session.expiresAt },
      now,
    ),
    questions: clientQuestions,
    feedback,
    progress: progressOf(
      clientQuestions.length,
      clientQuestions.filter((q) => q.answered).map((q) => q.position),
    ),
  };
}

export type SubmitResult =
  | { ok: true; feedback: Feedback; progress: Progress; replayed: boolean }
  | {
      ok: false;
      reason: "not_found" | "closed" | "invalid_response";
    };

/**
 * Grades on the server and answers once. A second submit for the same question
 * returns the first result unchanged — it neither regrades nor overwrites — so a
 * double click or a retry cannot change what was answered.
 */
export async function submitAnswer(
  scope: Scope,
  input: { sessionId: string; questionId: string; response: unknown },
  now: Date = new Date(),
): Promise<SubmitResult> {
  const [session] = await db
    .select({ status: interviewSessions.status, expiresAt: interviewSessions.expiresAt })
    .from(interviewSessions)
    .where(scope.owned(interviewSessions.userId, eq(interviewSessions.id, input.sessionId)))
    .limit(1);
  if (!session) return { ok: false, reason: "not_found" };

  const [question] = await db
    .select({
      id: interviewQuestions.id,
      kind: interviewQuestions.kind,
      options: interviewQuestions.options,
      answerKey: interviewQuestions.answerKey,
      explanation: interviewQuestions.explanation,
    })
    .from(interviewQuestions)
    .where(
      scope.owned(
        interviewQuestions.userId,
        eq(interviewQuestions.id, input.questionId),
        eq(interviewQuestions.sessionId, input.sessionId),
      ),
    )
    .limit(1);
  if (!question) return { ok: false, reason: "not_found" };

  const options = optionsSchema.safeParse(question.options);
  const key = answerKeySchema.safeParse(question.answerKey);
  const response = responseSchema.safeParse(input.response);
  if (!options.success || !key.success) return { ok: false, reason: "not_found" };
  if (!response.success || !responseFitsOptions(options.data, response.data)) {
    return { ok: false, reason: "invalid_response" };
  }

  const kind = question.kind as QuestionKind;
  const grade = gradeResponse(kind, key.data, response.data);
  const feedback: Feedback = {
    correct: grade.correct,
    correctOptionIds: key.data.correct,
    explanation: question.explanation ?? "",
  };

  const status = effectiveStatus(
    { status: session.status as SessionStatus, expiresAt: session.expiresAt },
    now,
  );

  // A question already answered is answered, whatever has happened to the
  // session since: the replay is read-only.
  const [prior] = await db
    .select({ response: interviewAnswers.response })
    .from(interviewAnswers)
    .where(scope.owned(interviewAnswers.userId, eq(interviewAnswers.questionId, question.id)))
    .limit(1);
  if (prior) {
    const firstResponse = responseSchema.safeParse(prior.response);
    const first = firstResponse.success ? gradeResponse(kind, key.data, firstResponse.data) : grade;
    return {
      ok: true,
      replayed: true,
      feedback: { ...feedback, correct: first.correct },
      progress: await progressFor(scope, input.sessionId),
    };
  }

  if (status === "completed" || status === "expired") return { ok: false, reason: "closed" };

  if (status === "not_started") {
    await db
      .update(interviewSessions)
      .set({ status: "in_progress", startedAt: now })
      .where(
        scope.owned(
          interviewSessions.userId,
          eq(interviewSessions.id, input.sessionId),
          eq(interviewSessions.status, "not_started"),
        ),
      );
  }

  const inserted = await db
    .insert(interviewAnswers)
    .values({
      questionId: question.id,
      userId: scope.userId,
      response: response.data,
      evaluation: { correct: grade.correct },
    })
    .onConflictDoNothing({ target: interviewAnswers.questionId })
    .returning({ id: interviewAnswers.id });

  const progress = await progressFor(scope, input.sessionId);
  if (progress.done) {
    await db
      .update(interviewSessions)
      .set({ status: "completed", completedAt: now })
      .where(
        scope.owned(
          interviewSessions.userId,
          eq(interviewSessions.id, input.sessionId),
          eq(interviewSessions.status, "in_progress"),
        ),
      );
  }

  return { ok: true, replayed: inserted.length === 0, feedback, progress };
}

async function progressFor(scope: Scope, sessionId: string): Promise<Progress> {
  const rows = await db
    .select({
      position: interviewQuestions.position,
      answered: sql<boolean>`${interviewAnswers.id} is not null`,
    })
    .from(interviewQuestions)
    .leftJoin(interviewAnswers, eq(interviewAnswers.questionId, interviewQuestions.id))
    .where(scope.owned(interviewQuestions.userId, eq(interviewQuestions.sessionId, sessionId)));
  return progressOf(
    rows.length,
    rows.filter((r) => r.answered).map((r) => r.position),
  );
}

export async function listSessions(scope: Scope, planId: string) {
  return db
    .select({
      id: interviewSessions.id,
      mode: interviewSessions.mode,
      status: interviewSessions.status,
      createdAt: interviewSessions.createdAt,
      completedAt: interviewSessions.completedAt,
      expiresAt: interviewSessions.expiresAt,
    })
    .from(interviewSessions)
    .where(scope.owned(interviewSessions.userId, eq(interviewSessions.planId, planId)))
    .orderBy(desc(interviewSessions.createdAt))
    .limit(50);
}

/** Deletes a session, its questions and every answer in it. Permanent. */
export async function deleteSession(scope: Scope, sessionId: string): Promise<boolean> {
  const removed = await db
    .delete(interviewSessions)
    .where(scope.owned(interviewSessions.userId, eq(interviewSessions.id, sessionId)))
    .returning({ id: interviewSessions.id });
  return removed.length > 0;
}

/** Ids only, for tests that need to prove the rows are gone. */
export async function countAnswers(scope: Scope, sessionId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(interviewAnswers)
    .innerJoin(interviewQuestions, eq(interviewQuestions.id, interviewAnswers.questionId))
    .where(scope.owned(interviewAnswers.userId, eq(interviewQuestions.sessionId, sessionId)));
  return row?.total ?? 0;
}
