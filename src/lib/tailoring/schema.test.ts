import { describe, expect, it } from "vitest";

import { SAMPLE_JOB, sampleResume } from "@/test/resume";

import { EQUIVALENCES, aliasesFor } from "./equivalences";
import { readJobDescription } from "./heuristics";
import { computeCoverage } from "./matching";
import { analysisSchema, modelRequirementSchema } from "./schema";

/**
 * What the local rules produce has to be something the database will take back.
 * A reading that cannot be parsed after it is stored is not stored at all, and
 * the whole analysis is lost to the person who waited for it.
 */
describe("a reading the local rules produce", () => {
  const wrap = (jobText: string) => {
    const jobAnalysis = readJobDescription(jobText);
    const { jobMatch, coverage, explanation } = computeCoverage(sampleResume(), jobAnalysis);
    return {
      jobAnalysis,
      coverage,
      jobMatch,
      explanation,
      suggestions: [],
      source: "heuristic" as const,
      analyzedAt: new Date().toISOString(),
    };
  };

  it("can be stored and read back", () => {
    expect(analysisSchema.safeParse(wrap(SAMPLE_JOB)).success).toBe(true);
  });

  it("can be stored when an advert names every term the rules know", () => {
    const everything = EQUIVALENCES.map((e) => `Required: ${e.term}`).join("\n");
    const result = analysisSchema.safeParse(wrap(`${SAMPLE_JOB}\n${everything}`));
    expect(result.success).toBe(true);
  });

  it("has an alias list for every known term that fits what is stored", () => {
    for (const entry of EQUIVALENCES) {
      expect(aliasesFor(entry.term).length).toBeLessThanOrEqual(40);
    }
  });
});

describe("what a model may send", () => {
  it("is still held to twelve aliases per requirement", () => {
    const aliases = Array.from({ length: 13 }, (_, i) => `alias ${i}`);
    expect(modelRequirementSchema.safeParse({ name: "React", aliases }).success).toBe(false);
    expect(
      modelRequirementSchema.safeParse({ name: "React", aliases: aliases.slice(0, 12) }).success,
    ).toBe(true);
  });
});
