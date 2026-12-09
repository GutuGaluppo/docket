import { resumeSchema, type Resume } from "@/lib/resume/schema";
import { hasResumeContent } from "@/lib/resume/text";
import type { ProvenanceMap } from "@/lib/resume/provenance";

import { readJobDescription } from "./heuristics";
import { computeCoverage } from "./matching";
import {
  assessRequirements,
  groupByImportance,
  summarize,
  tallyVerdicts,
  type ImportanceGroup,
  type VerdictTally,
} from "./verdicts";

/**
 * What the application page shows about an advert, decided in one place.
 *
 * Everything here is deterministic and free: the advert is read by rules, the
 * CV is compared by rules, and no model is asked anything. That is the point of
 * this view — it works for every account, costs nothing per page view, and
 * cannot be talked into a different answer by the text it reads.
 *
 * The advert is untrusted. It is capped before it is read, and nothing in it is
 * ever treated as an instruction; it is only ever matched against.
 */

export const ADVERT_READ_LIMIT = 20_000;

export type JobIntelligence =
  /** The entry has no advert stored, so there is nothing to read. */
  | { state: "no-advert" }
  /** Nothing in the advert looked like a requirement. */
  | { state: "no-requirements" }
  /** The advert was read; there is no CV (or an empty one) to compare it with. */
  | { state: "no-cv"; groups: ImportanceGroup[]; roleTitle: string }
  | {
      state: "ready";
      groups: ImportanceGroup[];
      tally: VerdictTally;
      summary: string;
      roleTitle: string;
    }
  /** Reading failed. Carries no detail: the advert and the CV stay out of messages. */
  | { state: "error" };

export function buildJobIntelligence(input: {
  jobDescription: string | null | undefined;
  resume: Resume | null;
  provenance: ProvenanceMap;
}): JobIntelligence {
  const advert = input.jobDescription?.trim();
  if (!advert) return { state: "no-advert" };

  try {
    const analysis = readJobDescription(advert.slice(0, ADVERT_READ_LIMIT));
    if (analysis.requirements.length === 0) return { state: "no-requirements" };

    if (!input.resume || !hasResumeContent(input.resume)) {
      const assessed = assessRequirements({
        analysis,
        coverage: {
          requirements: [],
          keywords: [],
          roleSignals: { title: null, seniority: null, domain: null },
        },
        resume: input.resume ?? resumeSchema.parse({}),
        provenance: {},
      }).map((a) => ({ ...a, verdict: "uncertain" as const, evidence: [], confirmedEvidence: 0 }));
      return { state: "no-cv", groups: groupByImportance(assessed), roleTitle: analysis.roleTitle };
    }

    const { coverage } = computeCoverage(input.resume, analysis);
    const assessed = assessRequirements({
      analysis,
      coverage,
      resume: input.resume,
      provenance: input.provenance,
    });
    return {
      state: "ready",
      groups: groupByImportance(assessed),
      tally: tallyVerdicts(assessed),
      summary: summarize(assessed),
      roleTitle: analysis.roleTitle,
    };
  } catch {
    return { state: "error" };
  }
}
