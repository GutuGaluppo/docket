import { describe, expect, it, vi } from "vitest";

import { generateQuiz, type GenerateDeps } from "./generate";
import type { QuizTopic } from "./quiz";

const topics: QuizTopic[] = Array.from({ length: 5 }, (_, i) => ({
  requirementId: `r${i}`,
  name: `Topic ${i}`,
  category: "tool",
  excerpt: `Excerpt ${i}`,
}));

const goodAnswer = {
  questions: topics.map((t, i) => ({
    requirementId: t.requirementId,
    kind: "single_select",
    prompt: `Which statement about topic ${i} is correct?`,
    options: [
      { id: "x1", label: `Right ${i}` },
      { id: "x2", label: `Wrong one ${i}` },
      { id: "x3", label: `Wrong two ${i}` },
    ],
    correct: ["x1"],
    explanation: `Because topic ${i} works that way.`,
  })),
};

function deps(over: Partial<GenerateDeps> = {}) {
  const calls: string[] = [];
  const base: GenerateDeps = {
    reserve: vi.fn(async () => {
      calls.push("reserve");
      return { ok: true as const, reservation: { id: "res-1" } };
    }),
    commit: vi.fn(async () => void calls.push("commit")),
    refund: vi.fn(async () => void calls.push("refund")),
    ask: vi.fn(async () => {
      calls.push("ask");
      return { ok: true as const, data: goodAnswer };
    }),
    persist: vi.fn(async () => {
      calls.push("persist");
      return { ok: true as const, sessionId: "s-1", created: true };
    }),
  };
  return { deps: { ...base, ...over }, calls };
}

describe("making a quiz", () => {
  it("reserves, asks, saves and commits, in that order", async () => {
    const { deps: d, calls } = deps();
    expect(await generateQuiz(topics, d)).toEqual({ ok: true, sessionId: "s-1", created: true });
    expect(calls).toEqual(["reserve", "ask", "persist", "commit"]);
  });

  it("does not reserve or ask when there is nothing worth asking about", async () => {
    const { deps: d, calls } = deps();
    expect(await generateQuiz([], d)).toEqual({ ok: false, reason: "no_topics" });
    expect(calls).toEqual([]);
  });

  it("does not ask the model when the place could not be reserved", async () => {
    for (const reason of ["disabled", "unavailable", "limit"] as const) {
      const { deps: d, calls } = deps({ reserve: async () => ({ ok: false, reason }) });
      expect(await generateQuiz(topics, d)).toEqual({ ok: false, reason });
      expect(calls).toEqual([]);
    }
  });

  it("refunds when the model fails, and saves nothing", async () => {
    const { deps: d, calls } = deps({ ask: async () => ({ ok: false, reason: "request" }) });
    expect(await generateQuiz(topics, d)).toEqual({ ok: false, reason: "model_unavailable" });
    expect(calls).toEqual(["reserve", "refund"]);
  });

  it("refunds when the answer is not a usable quiz, and saves nothing", async () => {
    const { deps: d, calls } = deps({
      ask: async () => ({ ok: true, data: { questions: goodAnswer.questions.slice(0, 2) } }),
    });
    expect(await generateQuiz(topics, d)).toEqual({ ok: false, reason: "invalid_output" });
    expect(calls).toEqual(["reserve", "refund"]);
    expect(d.persist).not.toHaveBeenCalled();
  });

  it("refunds when saving fails, and never commits", async () => {
    const { deps: d, calls } = deps({ persist: async () => ({ ok: false, reason: "db" }) });
    expect(await generateQuiz(topics, d)).toEqual({ ok: false, reason: "not_saved" });
    expect(calls).toEqual(["reserve", "ask", "refund"]);
  });

  it("refunds when something throws, and does not carry the error out", async () => {
    const { deps: d, calls } = deps({
      ask: async () => {
        throw new Error("Maria's CV: secret content");
      },
    });
    const result = await generateQuiz(topics, d);
    expect(result).toEqual({ ok: false, reason: "not_saved" });
    expect(JSON.stringify(result)).not.toContain("Maria");
    expect(calls).toEqual(["reserve", "refund"]);
  });

  it("reports a failure, and does not throw, even if the refund itself throws", async () => {
    const { deps: d } = deps({
      ask: async () => ({ ok: false, reason: "request" }),
      refund: async () => {
        throw new Error("down");
      },
    });
    await expect(generateQuiz(topics, d)).resolves.toEqual({ ok: false, reason: "not_saved" });
  });

  it("sends the model only topics, never anything about the person", async () => {
    const { deps: d } = deps();
    await generateQuiz(topics, d);
    const sent = (d.ask as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      system: string;
      text: string;
    };
    // The instructions are a constant. What varies per person is the message, and
    // it carries topics and advert sentences only.
    expect(sent.text).not.toMatch(/\bcv\b|resume|candidate/i);
    expect(sent.text).toContain("Topic 0");
  });
});
