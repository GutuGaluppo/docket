import { describe, expect, it } from "vitest";

import { resumeSchema } from "@/lib/resume/schema";
import { SAMPLE_JOB, sampleResume } from "@/test/resume";

import { ADVERT_READ_LIMIT, buildJobIntelligence } from "./intelligence";

const base = { resume: sampleResume(), provenance: {} };

describe("the application page's view of an advert", () => {
  it("says there is nothing to read when no advert is stored", () => {
    for (const jobDescription of [null, undefined, "", "   \n "]) {
      expect(buildJobIntelligence({ ...base, jobDescription })).toEqual({ state: "no-advert" });
    }
  });

  it("says so when the advert has no requirements in it", () => {
    expect(
      buildJobIntelligence({ ...base, jobDescription: "Lovely office, great people." }),
    ).toEqual({
      state: "no-requirements",
    });
  });

  it("lists the requirements without judging them when there is no CV", () => {
    for (const resume of [null, resumeSchema.parse({})]) {
      const view = buildJobIntelligence({ ...base, resume, jobDescription: SAMPLE_JOB });
      expect(view.state).toBe("no-cv");
      if (view.state !== "no-cv") continue;
      const all = view.groups.flatMap((g) => g.assessments);
      expect(all.length).toBeGreaterThan(0);
      expect(all.every((a) => a.verdict === "uncertain" && a.evidence.length === 0)).toBe(true);
      expect(all.every((a) => a.excerpt.length > 0)).toBe(true);
    }
  });

  it("assesses against the CV and summarises without a percentage", () => {
    const view = buildJobIntelligence({ ...base, jobDescription: SAMPLE_JOB });
    expect(view.state).toBe("ready");
    if (view.state !== "ready") return;
    expect(view.tally.total).toBe(view.groups.flatMap((g) => g.assessments).length);
    expect(view.summary).not.toMatch(/%|chance|likely|hired|probab/i);
    expect(view.groups[0]?.importance).toBe("required");
  });

  it("reads only the first part of an enormous advert", () => {
    const huge = `${SAMPLE_JOB}\n${"Required: nonsense skill. ".repeat(ADVERT_READ_LIMIT)}`;
    const started = Date.now();
    const view = buildJobIntelligence({ ...base, jobDescription: huge });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(["ready", "no-requirements"]).toContain(view.state);
  });

  it("is a pure function of its input", () => {
    const a = buildJobIntelligence({ ...base, jobDescription: SAMPLE_JOB });
    const b = buildJobIntelligence({ ...base, jobDescription: SAMPLE_JOB });
    expect(b).toEqual(a);
  });

  it("does not repeat the advert or the CV in an error", () => {
    const view = buildJobIntelligence({
      ...base,
      resume: { personal: null } as never,
      jobDescription: SAMPLE_JOB,
    });
    expect(JSON.stringify(view)).not.toContain("Frontend");
  });
});
