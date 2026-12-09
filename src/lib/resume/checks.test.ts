import { describe, expect, it } from "vitest";

import { sampleResume } from "@/test/resume";

import { checkCvBasics } from "./checks";
import { resumeSchema } from "./schema";

const codes = (...args: Parameters<typeof checkCvBasics>) =>
  checkCvBasics(...args).map((f) => f.code);

describe("basic checks on a CV", () => {
  it("has nothing to say about the fixture beyond the missing phone", () => {
    expect(codes(sampleResume())).toEqual(["no-phone"]);
  });

  it("flags what a reader needs and the CV lacks", () => {
    expect(codes(resumeSchema.parse({}))).toEqual([
      "no-name",
      "no-email",
      "no-phone",
      "no-experience",
    ]);
  });

  it("points at the entry or bullet it means", () => {
    const resume = sampleResume();
    resume.experience[0]!.startDate = "";
    resume.experience[0]!.bullets[0]!.text = "x".repeat(401);
    const findings = checkCvBasics(resume);
    expect(findings.find((f) => f.code === "experience-without-dates")?.key).toBe(
      "experience/exp-loudly",
    );
    expect(findings.find((f) => f.code === "long-bullet")?.key).toBe(
      "experience/exp-loudly/bullets/bul-1",
    );
  });

  it("warns about length without suggesting anything be cut", () => {
    const findings = checkCvBasics(sampleResume(), 3);
    const pages = findings.find((f) => f.code === "many-pages");
    expect(pages?.message).toContain("3 pages");
    expect(pages?.message).toContain("nothing was cut");
    expect(codes(sampleResume(), 2)).not.toContain("many-pages");
  });

  it("does not claim approval or a score", () => {
    for (const finding of checkCvBasics(resumeSchema.parse({}))) {
      expect(finding.message).not.toMatch(/approved|score|%|pass/i);
    }
  });
});
