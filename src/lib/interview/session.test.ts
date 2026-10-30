import { describe, expect, it } from "vitest";

import {
  SESSION_LIFETIME_DAYS,
  answerKeySchema,
  canMoveSession,
  effectiveStatus,
  gradeResponse,
  optionsSchema,
  progressOf,
  questionIsValid,
  responseFitsOptions,
  sessionExpiry,
} from "./session";

const opts = (...ids: string[]) => ids.map((id) => ({ id, label: `Option ${id}` }));

describe("session states", () => {
  it("moves forward and never back", () => {
    expect(canMoveSession("not_started", "in_progress")).toBe(true);
    expect(canMoveSession("in_progress", "completed")).toBe(true);
    expect(canMoveSession("completed", "in_progress")).toBe(false);
    expect(canMoveSession("expired", "in_progress")).toBe(false);
    expect(canMoveSession("not_started", "completed")).toBe(false);
  });

  it("reads an unfinished session past its expiry as expired, and leaves finished ones alone", () => {
    const now = new Date("2026-11-01T00:00:00Z");
    const past = new Date("2026-10-31T00:00:00Z");
    const future = new Date("2026-11-02T00:00:00Z");
    expect(effectiveStatus({ status: "in_progress", expiresAt: past }, now)).toBe("expired");
    expect(effectiveStatus({ status: "in_progress", expiresAt: future }, now)).toBe("in_progress");
    expect(effectiveStatus({ status: "completed", expiresAt: past }, now)).toBe("completed");
  });

  it("expires after the lifetime", () => {
    const start = new Date("2026-11-01T00:00:00Z");
    expect(sessionExpiry(start).getTime() - start.getTime()).toBe(
      SESSION_LIFETIME_DAYS * 24 * 60 * 60 * 1000,
    );
  });
});

describe("what makes a question valid", () => {
  const key = (...correct: string[]) => ({ correct });

  it("needs exactly one correct option for a single select", () => {
    expect(
      questionIsValid({ kind: "single_select", options: opts("a", "b", "c"), key: key("a") }),
    ).toBe(true);
    expect(
      questionIsValid({ kind: "single_select", options: opts("a", "b", "c"), key: key("a", "b") }),
    ).toBe(false);
  });

  it("rejects a key that names an option that does not exist, or names one twice", () => {
    expect(questionIsValid({ kind: "single_select", options: opts("a", "b"), key: key("z") })).toBe(
      false,
    );
    expect(
      questionIsValid({ kind: "multi_select", options: opts("a", "b", "c"), key: key("a", "a") }),
    ).toBe(false);
  });

  it("needs two options for true/false, one of them correct", () => {
    expect(questionIsValid({ kind: "true_false", options: opts("t", "f"), key: key("t") })).toBe(
      true,
    );
    expect(
      questionIsValid({ kind: "true_false", options: opts("t", "f", "x"), key: key("t") }),
    ).toBe(false);
  });

  it("does not accept a multi select where everything, or nothing, is correct", () => {
    expect(
      questionIsValid({ kind: "multi_select", options: opts("a", "b", "c"), key: key("a", "b") }),
    ).toBe(true);
    expect(
      questionIsValid({ kind: "multi_select", options: opts("a", "b"), key: key("a", "b") }),
    ).toBe(false);
  });

  it("requires unique option ids and a sensible number of them", () => {
    expect(optionsSchema.safeParse(opts("a", "a")).success).toBe(false);
    expect(optionsSchema.safeParse(opts("a")).success).toBe(false);
    expect(optionsSchema.safeParse(opts("a", "b", "c", "d", "e", "f", "g")).success).toBe(false);
    expect(answerKeySchema.safeParse({ correct: [] }).success).toBe(false);
  });
});

describe("grading", () => {
  it("is an exact match on the selected set, in any order", () => {
    const key = { correct: ["a", "c"] };
    expect(gradeResponse("multi_select", key, { selected: ["c", "a"] }).correct).toBe(true);
    expect(gradeResponse("multi_select", key, { selected: ["a"] })).toMatchObject({
      correct: false,
      missed: ["c"],
    });
    expect(gradeResponse("multi_select", key, { selected: ["a", "b", "c"] })).toMatchObject({
      correct: false,
      extra: ["b"],
    });
  });

  it("does not let a single-choice question be answered with several options", () => {
    const key = { correct: ["a"] };
    expect(gradeResponse("single_select", key, { selected: ["a", "b"] }).correct).toBe(false);
    expect(gradeResponse("single_select", key, { selected: [] }).correct).toBe(false);
    expect(gradeResponse("single_select", key, { selected: ["a"] }).correct).toBe(true);
  });

  it("checks that a response only names options the question has", () => {
    expect(responseFitsOptions(opts("a", "b"), { selected: ["a"] })).toBe(true);
    expect(responseFitsOptions(opts("a", "b"), { selected: ["zzz"] })).toBe(false);
  });
});

describe("progress", () => {
  it("finds the first unanswered question and knows when it is done", () => {
    expect(progressOf(5, [])).toEqual({ total: 5, answered: 0, next: 1, done: false });
    expect(progressOf(5, [1, 2, 4])).toEqual({ total: 5, answered: 3, next: 3, done: false });
    expect(progressOf(3, [1, 2, 3])).toEqual({ total: 3, answered: 3, next: null, done: true });
  });

  it("is never done with nothing to answer", () => {
    expect(progressOf(0, []).done).toBe(false);
  });
});
