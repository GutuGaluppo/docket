"use server";

import { revalidatePath } from "next/cache";

import { generateQuiz } from "@/lib/interview/generate";
import { quizTopics } from "@/lib/interview/quiz";
import { CV_ANALYSIS_ENABLED, CV_ANALYSIS_UNAVAILABLE } from "@/lib/features";
import { fingerprintJob, fingerprintResume } from "@/lib/tailoring/fingerprint";
import { buildJobIntelligence } from "@/lib/tailoring/intelligence";
import { sessionIdSchema, startQuizSchema, submitAnswerSchema } from "@/lib/validation/resume";
import { requireScope, UnauthenticatedError } from "@/server/auth/session";
import { QUIZ_GENERATIONS_PER_MONTH } from "@/server/billing/limits";
import { getEntry } from "@/server/db/queries/applications";
import { getResume, getResumeProvenance } from "@/server/db/queries/resumes";
import type { Scope } from "@/server/db/queries/scope";
import {
  createPlan,
  createQuizSession,
  deleteSession,
  findSessionByKey,
  getLatestPlan,
  markPlanStale,
  submitAnswer,
} from "@/server/db/queries/training";
import { isModelConfigured, requestJson } from "@/server/tailoring/model";
import { commitUsage, refundUsage, reserveUsage } from "@/server/usage/ledger";

/**
 * Every write practice makes: session, then Zod, then the query, like the CV's
 * actions. The model is reached from one place, behind a reservation in the usage
 * ledger, and a failure anywhere gives the reservation back.
 */
type Failure = { ok: false; error: string };

async function scopeOrError(): Promise<Scope | Failure> {
  if (!CV_ANALYSIS_ENABLED) return { ok: false, error: CV_ANALYSIS_UNAVAILABLE };
  try {
    return await requireScope();
  } catch (error) {
    if (error instanceof UnauthenticatedError) return { ok: false, error: "Sign in first." };
    throw error;
  }
}

const isFailure = (value: unknown): value is Failure =>
  typeof value === "object" && value !== null && "ok" in value && value.ok === false;

const FAILURES: Record<string, string> = {
  no_topics:
    "There is nothing in this advert to quiz you on. Quizzes cover technologies, tools and practices your CV does not already show.",
  disabled: "Quizzes are paused right now.",
  unavailable: "Quizzes are not available on this plan.",
  limit: "That is the number of quizzes included this month. The count resets on the first.",
  model_unavailable: "The quiz could not be written this time. Nothing was used up.",
  invalid_output: "The quiz did not come out well enough to use. Nothing was used up.",
  not_saved: "The quiz could not be saved. Nothing was used up.",
};

export type StartQuizResult = { ok: true; sessionId: string } | Failure;

export async function startQuiz(input: unknown): Promise<StartQuizResult> {
  const scope = await scopeOrError();
  if (isFailure(scope)) return scope;

  const parsed = startQuizSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That quiz could not be started." };
  const { applicationId, requestId } = parsed.data;

  // A repeat of a request that already made a quiz returns it. Nothing is spent twice.
  const key = `quiz:${applicationId}:${requestId}`;
  const existing = await findSessionByKey(scope, key);
  if (existing) return { ok: true, sessionId: existing };

  if (!isModelConfigured()) {
    return { ok: false, error: "Quizzes are not available here yet." };
  }

  const [entry, resume] = await Promise.all([getEntry(scope, applicationId), getResume(scope)]);
  if (!entry || !entry.jobDescription) return { ok: false, error: "That advert was not found." };
  if (!resume) return { ok: false, error: "Add your CV first." };

  const view = buildJobIntelligence({
    jobDescription: entry.jobDescription,
    resume: resume.content,
    provenance: (await getResumeProvenance(scope, resume.id)) ?? {},
  });
  if (view.state !== "ready") return { ok: false, error: FAILURES.no_topics! };
  const topics = quizTopics(view.groups.flatMap((g) => g.assessments));

  // The plan is tied to the two documents it was made from. When either changed,
  // the old plan is kept as it was and a new one is made.
  const resumeFingerprint = fingerprintResume(resume.content);
  const jobFingerprint = fingerprintJob(entry.jobDescription);
  let plan = await getLatestPlan(scope, applicationId);
  if (
    !plan ||
    plan.status !== "active" ||
    plan.resumeFingerprint !== resumeFingerprint ||
    plan.jobFingerprint !== jobFingerprint
  ) {
    if (plan && plan.status === "active") await markPlanStale(scope, plan.id);
    plan = await createPlan(scope, {
      applicationId,
      resumeFingerprint,
      jobFingerprint,
      content: { topics: topics.map((t) => t.requirementId) },
    });
  }
  if (!plan) return { ok: false, error: "That advert was not found." };
  const planId = plan.id;

  const result = await generateQuiz(topics, {
    reserve: () =>
      reserveUsage(scope, { operation: "quiz_generation", limit: QUIZ_GENERATIONS_PER_MONTH }),
    commit: (reservation) => commitUsage(scope, reservation),
    refund: (reservation) => refundUsage(scope, reservation),
    ask: ({ system, text }) => requestJson({ system, parts: [{ type: "text", text }] }),
    persist: (questions) => createQuizSession(scope, { planId, idempotencyKey: key, questions }),
    shuffle: shuffled,
  });

  if (!result.ok) return { ok: false, error: FAILURES[result.reason] ?? FAILURES.not_saved! };

  revalidatePath(`/applications/${applicationId}`);
  return { ok: true, sessionId: result.sessionId };
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export type SubmitQuizAnswerResult =
  | {
      ok: true;
      feedback: { correct: boolean; correctOptionIds: string[]; explanation: string };
      progress: { total: number; answered: number; next: number | null; done: boolean };
    }
  | Failure;

export async function submitQuizAnswer(input: unknown): Promise<SubmitQuizAnswerResult> {
  const scope = await scopeOrError();
  if (isFailure(scope)) return scope;

  const parsed = submitAnswerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That answer could not be saved." };

  const result = await submitAnswer(scope, {
    sessionId: parsed.data.sessionId,
    questionId: parsed.data.questionId,
    response: { selected: parsed.data.selected },
  });
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "closed"
          ? "This quiz has finished or expired."
          : result.reason === "invalid_response"
            ? "Choose one of the options shown."
            : "That question was not found.",
    };
  }
  return { ok: true, feedback: result.feedback, progress: result.progress };
}

export async function deleteQuizSession(input: unknown): Promise<{ ok: true } | Failure> {
  const scope = await scopeOrError();
  if (isFailure(scope)) return scope;

  const parsed = sessionIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That quiz could not be deleted." };

  const removed = await deleteSession(scope, parsed.data.sessionId);
  return removed ? { ok: true } : { ok: false, error: "That quiz was not found." };
}
