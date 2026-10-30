import type { Resume } from "@/lib/resume/schema";
import { resumeElements } from "@/lib/resume/target";
import { confirmedFacts, type ProvenanceMap } from "@/lib/resume/provenance";

import type {
  CoverageReport,
  JobAnalysis,
  JobRequirement,
  MatchEvidence,
  RequirementImportance,
  RequirementMatchResult,
} from "./types";

/**
 * What an advert asks for and what the CV says about it, in words rather than
 * in a number.
 *
 * The rule that shapes everything here: a verdict is only as strong as its
 * evidence. A requirement is `evidenced` when the CV's own text supports it and
 * the reading was confident; anything weaker is `uncertain`, and a requirement
 * the CV says nothing about is `not_evidenced` — which is a statement about the
 * document, never about the person. Absence of evidence does not prove absence
 * of skill, and nothing here is allowed to read as if it did.
 *
 * Nothing is invented. Every assessment carries the lines of the CV that
 * justify it and the sentence of the advert it answers; an assessment without
 * either is not produced.
 */

export type RequirementVerdict =
  "evidenced" | "partially_evidenced" | "not_evidenced" | "uncertain";

export const VERDICT_LABELS: Record<RequirementVerdict, string> = {
  evidenced: "Evidenced in your CV",
  partially_evidenced: "Partly evidenced",
  not_evidenced: "Not evidenced in your CV",
  uncertain: "Unclear from your CV",
};

/** The one line to show under a verdict, so the limits of the verdict are never implied. */
export const VERDICT_NOTES: Record<RequirementVerdict, string> = {
  evidenced: "The CV says this in its own words.",
  partially_evidenced: "The CV touches on this without fully covering it.",
  not_evidenced:
    "Nothing in the CV speaks to this. That says what the document shows, not what you can do.",
  uncertain: "The reading was not sure. Check the lines below before relying on it.",
};

/** Below this, a confident-sounding verdict is not trusted as one. */
export const CONFIDENCE_FLOOR = 0.6;

/** An advert sentence is shown, never executed; this only keeps it a sentence. */
export const EXCERPT_LIMIT = 280;

export type AssessedEvidence = MatchEvidence & {
  /** The person vouched for these exact words (see `lib/resume/provenance`). */
  confirmed: boolean;
};

export type RequirementAssessment = {
  requirementId: string;
  name: string;
  category: JobRequirement["category"];
  importance: RequirementImportance;
  /** The sentence of the advert this came from, clipped. Plain text only. */
  excerpt: string;
  verdict: RequirementVerdict;
  evidence: AssessedEvidence[];
  /** How many of those lines the person has confirmed. */
  confirmedEvidence: number;
  reasoning?: string;
};

export function clipExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= EXCERPT_LIMIT ? flat : `${flat.slice(0, EXCERPT_LIMIT - 1).trimEnd()}…`;
}

/**
 * One result, read as a verdict.
 *
 * `strong` with no lines behind it is not `evidenced`: a claim with nothing to
 * point at is exactly what must not be shown as fact. Low confidence, in either
 * direction, is `uncertain` rather than rounded to the nearest answer.
 */
export function verdictFor(result: RequirementMatchResult | undefined): RequirementVerdict {
  if (!result) return "uncertain";
  const grounded = result.evidence.length > 0;
  const sure = Number.isFinite(result.confidence) && result.confidence >= CONFIDENCE_FLOOR;

  switch (result.match) {
    case "strong":
      return grounded && sure ? "evidenced" : "uncertain";
    case "partial":
      return grounded && sure ? "partially_evidenced" : "uncertain";
    case "missing":
      return sure ? "not_evidenced" : "uncertain";
    default:
      return "uncertain";
  }
}

const IMPORTANCE_ORDER: RequirementImportance[] = ["required", "important", "preferred"];

/**
 * Every requirement of the advert, assessed against the CV as it is now.
 *
 * Evidence that points at an element the CV no longer has is dropped rather
 * than shown, and a requirement left with none of its lines cannot stay
 * `evidenced`.
 */
export function assessRequirements(input: {
  analysis: JobAnalysis;
  coverage: CoverageReport;
  resume: Resume;
  provenance: ProvenanceMap;
}): RequirementAssessment[] {
  const confirmed = confirmedFacts(input.provenance, input.resume);
  const present = new Set(resumeElements(input.resume).map((e) => e.key));
  const results = new Map(input.coverage.requirements.map((r) => [r.requirementId, r]));

  const assessments = input.analysis.requirements.map((requirement): RequirementAssessment => {
    const result = results.get(requirement.id);
    const evidence: AssessedEvidence[] = (result?.evidence ?? [])
      .filter((line) => line.key === undefined || present.has(line.key))
      .map((line) => ({
        ...line,
        confirmed: line.key !== undefined && confirmed.has(line.key),
      }));

    const grounded = result ? { ...result, evidence } : undefined;
    return {
      requirementId: requirement.id,
      name: requirement.name,
      category: requirement.category,
      importance: requirement.importance,
      excerpt: clipExcerpt(requirement.sourceText),
      verdict: verdictFor(grounded),
      evidence,
      confirmedEvidence: evidence.filter((e) => e.confirmed).length,
      reasoning: result?.reasoning,
    };
  });

  return assessments.sort(
    (a, b) => IMPORTANCE_ORDER.indexOf(a.importance) - IMPORTANCE_ORDER.indexOf(b.importance),
  );
}

export type ImportanceGroup = {
  importance: RequirementImportance;
  label: string;
  assessments: RequirementAssessment[];
};

const GROUP_LABELS: Record<RequirementImportance, string> = {
  required: "Required",
  important: "Important",
  preferred: "Preferred",
};

/** Required, then important, then preferred; empty groups are left out. */
export function groupByImportance(assessments: RequirementAssessment[]): ImportanceGroup[] {
  return IMPORTANCE_ORDER.map((importance) => ({
    importance,
    label: GROUP_LABELS[importance],
    assessments: assessments.filter((a) => a.importance === importance),
  })).filter((group) => group.assessments.length > 0);
}

export type VerdictTally = Record<RequirementVerdict, number> & { total: number };

export function tallyVerdicts(assessments: RequirementAssessment[]): VerdictTally {
  const tally: VerdictTally = {
    evidenced: 0,
    partially_evidenced: 0,
    not_evidenced: 0,
    uncertain: 0,
    total: assessments.length,
  };
  for (const assessment of assessments) tally[assessment.verdict] += 1;
  return tally;
}

/**
 * One honest sentence in place of a percentage. It counts requirements by
 * verdict and says nothing about the chance of an answer, an interview or an
 * offer, because nothing in this reading can know that.
 */
export function summarize(assessments: RequirementAssessment[]): string {
  if (assessments.length === 0) return "No requirements were found in this advert.";

  const required = assessments.filter((a) => a.importance === "required");
  const parts: string[] = [];
  if (required.length > 0) {
    const covered = required.filter((a) => a.verdict === "evidenced").length;
    parts.push(`${covered} of ${required.length} required ${plural(required.length)} evidenced`);
  }
  const rest = assessments.filter((a) => a.importance !== "required");
  if (rest.length > 0) {
    const covered = rest.filter((a) => a.verdict === "evidenced").length;
    parts.push(`${covered} of ${rest.length} other ${plural(rest.length)} evidenced`);
  }
  const unclear = assessments.filter((a) => a.verdict === "uncertain").length;
  if (unclear > 0) parts.push(`${unclear} unclear`);
  return `${parts.join(", ")}.`;
}

function plural(count: number): string {
  return count === 1 ? "requirement" : "requirements";
}
