import { describe, expect, it } from "vitest";

import type { RequirementAssessment } from "@/lib/tailoring/verdicts";

import {
  GAP_ACTION_LABELS,
  HONESTY_LINE,
  buildGapCards,
  buildStrengthCards,
  hubReadiness,
} from "./gaps";

const line = {
  source: "experience" as const,
  text: "Built the subscription flow in React.",
  confirmed: false,
};

const make = (over: Partial<RequirementAssessment>): RequirementAssessment => ({
  requirementId: "r",
  name: "GraphQL",
  category: "skill",
  importance: "required",
  excerpt: "We use GraphQL everywhere.",
  verdict: "not_evidenced",
  evidence: [],
  confirmedEvidence: 0,
  ...over,
});

describe("gap cards", () => {
  it("makes a card for everything not fully evidenced, and none for what is", () => {
    const cards = buildGapCards([
      make({ requirementId: "a", verdict: "evidenced", evidence: [line] }),
      make({ requirementId: "b", verdict: "not_evidenced" }),
      make({ requirementId: "c", verdict: "partially_evidenced", evidence: [line] }),
      make({ requirementId: "d", verdict: "uncertain" }),
    ]);
    expect(cards.map((c) => c.requirementId).sort()).toEqual(["b", "c", "d"]);
  });

  it("chooses an action that fits the verdict and the kind of requirement", () => {
    const action = (over: Partial<RequirementAssessment>) => buildGapCards([make(over)])[0]!.action;
    expect(action({ verdict: "not_evidenced", category: "tool" })).toBe("study_concept");
    expect(action({ verdict: "not_evidenced", category: "experience" })).toBe(
      "review_required_condition",
    );
    expect(action({ verdict: "not_evidenced", category: "responsibility" })).toBe(
      "practice_hypothetical",
    );
    expect(action({ verdict: "partially_evidenced", evidence: [line] })).toBe(
      "prepare_real_example",
    );
    expect(action({ verdict: "uncertain" })).toBe("clarify_profile");
  });

  it("never asks anyone to produce an example they do not have", () => {
    const verdicts = ["not_evidenced", "uncertain", "partially_evidenced"] as const;
    const categories = [
      "skill",
      "tool",
      "practice",
      "experience",
      "responsibility",
      "domain",
      "soft_skill",
    ] as const;
    for (const verdict of verdicts) {
      for (const category of categories) {
        const [card] = buildGapCards([
          make({ verdict, category, evidence: verdict === "partially_evidenced" ? [line] : [] }),
        ]);
        expect(card!.guidance).not.toMatch(/make up|invent|fabricate|pretend|claim you/i);
        if (card!.action === "prepare_real_example") expect(card!.guidance).toContain(HONESTY_LINE);
        expect(card!.alsoConsider).not.toContain(card!.action);
      }
    }
  });

  it("says what the document shows, not what the person can do", () => {
    const [card] = buildGapCards([make({ verdict: "not_evidenced", category: "tool" })]);
    expect(card!.guidance).toContain("Your CV");
    expect(card!.guidance).not.toMatch(/you (lack|cannot|can't|are not able)|unqualified|weak/i);
  });

  it("puts required before preferred, and the least covered first within each", () => {
    const cards = buildGapCards([
      make({ requirementId: "p", importance: "preferred", verdict: "not_evidenced" }),
      make({
        requirementId: "r2",
        importance: "required",
        verdict: "partially_evidenced",
        evidence: [line],
      }),
      make({ requirementId: "r1", importance: "required", verdict: "not_evidenced" }),
    ]);
    expect(cards.map((c) => c.requirementId)).toEqual(["r1", "r2", "p"]);
  });

  it("carries the advert's sentence and the CV's own lines, as stored", () => {
    const [card] = buildGapCards([
      make({ verdict: "partially_evidenced", evidence: [{ ...line, confirmed: true }] }),
    ]);
    expect(card!.excerpt).toBe("We use GraphQL everywhere.");
    expect(card!.evidence).toEqual([{ text: line.text, confirmed: true }]);
  });

  it("has a label for every action", () => {
    for (const card of buildGapCards([make({})])) {
      expect(GAP_ACTION_LABELS[card.action]).toBeTruthy();
      for (const other of card.alsoConsider) expect(GAP_ACTION_LABELS[other]).toBeTruthy();
    }
  });
});

describe("strength cards", () => {
  it("only exist where the CV has a line to point at", () => {
    const cards = buildStrengthCards([
      make({ requirementId: "a", verdict: "evidenced", evidence: [line] }),
      make({ requirementId: "b", verdict: "evidenced", evidence: [] }),
      make({ requirementId: "c", verdict: "partially_evidenced", evidence: [line] }),
    ]);
    expect(cards.map((c) => c.requirementId)).toEqual(["a"]);
    expect(cards[0]!.evidence.length).toBeGreaterThan(0);
  });
});

describe("hub readiness", () => {
  it("walks from missing pieces to ready, in order", () => {
    expect(hubReadiness({ hasAdvert: false, hasCv: false, confirmedClaims: 0 }).state).toBe(
      "missing-job",
    );
    expect(hubReadiness({ hasAdvert: true, hasCv: false, confirmedClaims: 0 }).state).toBe(
      "missing-profile",
    );
    expect(hubReadiness({ hasAdvert: true, hasCv: true, confirmedClaims: 0 }).state).toBe(
      "needs-review",
    );
    expect(hubReadiness({ hasAdvert: true, hasCv: true, confirmedClaims: 2 }).state).toBe("ready");
  });
});
