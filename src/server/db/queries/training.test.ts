import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { interviewQuestions, users } from "@/server/db/schema";
import { createEntry, deleteEntry } from "./applications";
import { createScope } from "./scope";
import {
  countAnswers,
  createPlan,
  createQuizSession,
  deleteSession,
  getLatestPlan,
  getSessionForClient,
  listSessions,
  markPlanStale,
  submitAnswer,
} from "./training";

/**
 * Interview practice against a real database. Needs migrations applied to a
 * throwaway one: TEST_DATABASE_URL="postgresql://…" pnpm test. Skipped without it.
 */
const url = process.env.TEST_DATABASE_URL;

const opts = [
  { id: "a", label: "First" },
  { id: "b", label: "Second" },
  { id: "c", label: "Third" },
];
const question = (n: number) => ({
  kind: "single_select" as const,
  requirementRef: `req-${n}`,
  prompt: `Question ${n}?`,
  options: opts,
  answerKey: { correct: ["b"] },
  explanation: `Because ${n}.`,
});

describe.skipIf(!url)("interview practice", () => {
  const stamp = Date.now();
  const owner = { id: `test-iv-${stamp}`, email: `iv-${stamp}@docket.test` };
  const stranger = { id: `test-iv-x-${stamp}`, email: `iv-x-${stamp}@docket.test` };
  const ownerScope = createScope(owner.id);
  const strangerScope = createScope(stranger.id);

  let planId = "";
  let applicationId = "";

  const entry = (company: string) => ({
    company,
    website: "",
    position: "Engineer",
    city: "Berlin",
    country: "Germany",
    notes: "",
    jobDescription: "",
    tags: [],
    benefits: [],
  });

  beforeAll(async () => {
    await db.insert(users).values([
      { id: owner.id, email: owner.email },
      { id: stranger.id, email: stranger.email },
    ]);
    applicationId = (await createEntry(ownerScope, entry("Practice Co"))).id;
    const plan = await createPlan(ownerScope, {
      applicationId,
      resumeFingerprint: "r1",
      jobFingerprint: "j1",
      content: {},
    });
    planId = plan!.id;
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, owner.id));
    await db.delete(users).where(eq(users.id, stranger.id));
  });

  it("does not let a stranger make a plan for someone else's application", async () => {
    expect(
      await createPlan(strangerScope, {
        applicationId,
        resumeFingerprint: "r",
        jobFingerprint: "j",
        content: {},
      }),
    ).toBeNull();
    expect(await getLatestPlan(strangerScope, applicationId)).toBeNull();
  });

  it("refuses a quiz with an invalid question, and writes nothing", async () => {
    const bad = { ...question(1), answerKey: { correct: ["a", "b"] } };
    expect(
      await createQuizSession(ownerScope, {
        planId,
        idempotencyKey: "bad-1",
        questions: [question(1), bad],
      }),
    ).toEqual({ ok: false, reason: "invalid_question" });
    expect(await listSessions(ownerScope, planId)).toEqual([]);
  });

  it("makes a quiz once per idempotency key", async () => {
    const questions = [1, 2, 3, 4, 5].map(question);
    const first = await createQuizSession(ownerScope, { planId, idempotencyKey: "k-1", questions });
    const second = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-1",
      questions,
    });
    expect(first).toMatchObject({ ok: true, created: true });
    expect(second).toMatchObject({ ok: true, created: false });
    if (first.ok && second.ok) expect(second.sessionId).toBe(first.sessionId);
  });

  it("never shows the browser an answer key or an explanation before an answer", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-secret",
      questions: [1, 2].map(question),
    });
    if (!made.ok) throw new Error(made.reason);
    const view = await getSessionForClient(ownerScope, made.sessionId);
    const text = JSON.stringify(view);
    expect(text).not.toContain("answerKey");
    expect(text).not.toContain("Because");
    expect(view?.feedback).toEqual({});
    expect(view?.questions).toHaveLength(2);
  });

  it("grades on the server, answers once, and replays without changing the answer", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-grade",
      questions: [1, 2].map(question),
    });
    if (!made.ok) throw new Error(made.reason);
    const view = await getSessionForClient(ownerScope, made.sessionId);
    const [q1, q2] = view!.questions;

    const wrong = await submitAnswer(ownerScope, {
      sessionId: made.sessionId,
      questionId: q1!.id,
      response: { selected: ["a"] },
    });
    expect(wrong).toMatchObject({ ok: true, replayed: false, feedback: { correct: false } });

    // Trying again with the right answer does not rewrite what was answered.
    const again = await submitAnswer(ownerScope, {
      sessionId: made.sessionId,
      questionId: q1!.id,
      response: { selected: ["b"] },
    });
    expect(again).toMatchObject({ ok: true, replayed: true, feedback: { correct: false } });
    expect(await countAnswers(ownerScope, made.sessionId)).toBe(1);

    const last = await submitAnswer(ownerScope, {
      sessionId: made.sessionId,
      questionId: q2!.id,
      response: { selected: ["b"] },
    });
    expect(last).toMatchObject({ ok: true, feedback: { correct: true }, progress: { done: true } });
    expect((await getSessionForClient(ownerScope, made.sessionId))?.status).toBe("completed");

    const after = await getSessionForClient(ownerScope, made.sessionId);
    expect(after?.feedback[q1!.id]?.explanation).toBe("Because 1.");
  });

  it("rejects a response naming an option that does not exist", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-bad-response",
      questions: [question(1)],
    });
    if (!made.ok) throw new Error(made.reason);
    const view = await getSessionForClient(ownerScope, made.sessionId);
    expect(
      await submitAnswer(ownerScope, {
        sessionId: made.sessionId,
        questionId: view!.questions[0]!.id,
        response: { selected: ["zzz"] },
      }),
    ).toEqual({ ok: false, reason: "invalid_response" });
  });

  it("closes an expired session to new answers", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-expire",
      questions: [question(1)],
    });
    if (!made.ok) throw new Error(made.reason);
    const view = await getSessionForClient(ownerScope, made.sessionId);
    const later = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    expect(
      await submitAnswer(
        ownerScope,
        {
          sessionId: made.sessionId,
          questionId: view!.questions[0]!.id,
          response: { selected: ["b"] },
        },
        later,
      ),
    ).toEqual({ ok: false, reason: "closed" });
  });

  it("shows a stranger nothing, and lets them change nothing", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-stranger",
      questions: [question(1)],
    });
    if (!made.ok) throw new Error(made.reason);
    const [q] = (await db
      .select({ id: interviewQuestions.id })
      .from(interviewQuestions)
      .where(eq(interviewQuestions.sessionId, made.sessionId))) as Array<{ id: string }>;

    expect(await getSessionForClient(strangerScope, made.sessionId)).toBeNull();
    expect(
      await submitAnswer(strangerScope, {
        sessionId: made.sessionId,
        questionId: q!.id,
        response: { selected: ["b"] },
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(await deleteSession(strangerScope, made.sessionId)).toBe(false);
    expect(await markPlanStale(strangerScope, planId)).toBe(false);
    expect(
      await createQuizSession(strangerScope, {
        planId,
        idempotencyKey: "x",
        questions: [question(1)],
      }),
    ).toEqual({
      ok: false,
      reason: "plan_not_found",
    });
  });

  it("deletes a session with every question and answer in it", async () => {
    const made = await createQuizSession(ownerScope, {
      planId,
      idempotencyKey: "k-delete",
      questions: [question(1)],
    });
    if (!made.ok) throw new Error(made.reason);
    const view = await getSessionForClient(ownerScope, made.sessionId);
    await submitAnswer(ownerScope, {
      sessionId: made.sessionId,
      questionId: view!.questions[0]!.id,
      response: { selected: ["b"] },
    });
    expect(await deleteSession(ownerScope, made.sessionId)).toBe(true);
    expect(await getSessionForClient(ownerScope, made.sessionId)).toBeNull();
    expect(await countAnswers(ownerScope, made.sessionId)).toBe(0);
  });

  it("takes plans, sessions and answers with the application", async () => {
    const other = await createEntry(ownerScope, entry("Gone Co"));
    const plan = await createPlan(ownerScope, {
      applicationId: other.id,
      resumeFingerprint: "r",
      jobFingerprint: "j",
      content: {},
    });
    expect(plan).not.toBeNull();
    expect(await deleteEntry(ownerScope, other.id)).toBeTruthy();
    expect(await getLatestPlan(ownerScope, other.id)).toBeNull();
  });
});
