import type { RequirementAssessment, RequirementVerdict } from "@/lib/tailoring/verdicts";

/**
 * Where to put preparation, read straight off what the CV does and does not
 * evidence for this advert.
 *
 * No model, no cost and nothing new asked of anyone: every card is a function of
 * an assessment that already exists. The advice is written to be true for a
 * person who has the experience and for one who does not, and it never asks
 * anyone to produce an example they do not have. A gap here is a gap in what the
 * document shows, and each card says so rather than implying a missing skill.
 */

export type GapAction =
  | "study_concept"
  | "prepare_real_example"
  | "clarify_profile"
  | "practice_hypothetical"
  | "review_required_condition";

export const GAP_ACTION_LABELS: Record<GapAction, string> = {
  study_concept: "Study the concept",
  prepare_real_example: "Prepare a real example",
  clarify_profile: "Check your CV says it",
  practice_hypothetical: "Practise your reasoning",
  review_required_condition: "Weigh the condition",
};

/** Said on every card that suggests an example, so the line is never missed. */
export const HONESTY_LINE = "Only use experience you have actually had.";

export type GapCard = {
  requirementId: string;
  name: string;
  importance: RequirementAssessment["importance"];
  verdict: RequirementVerdict;
  /** The advert's own sentence, as stored. Plain text. */
  excerpt: string;
  action: GapAction;
  /** One or two sentences, fit to show. */
  guidance: string;
  /** Other ways to use the time, never including inventing anything. */
  alsoConsider: GapAction[];
  /** The CV's own lines for this requirement, with whether the person confirmed them. */
  evidence: Array<{ text: string; confirmed: boolean }>;
};

export type StrengthCard = {
  requirementId: string;
  name: string;
  importance: RequirementAssessment["importance"];
  excerpt: string;
  /** The CV's own lines. Always at least one: a strength with none is not a strength. */
  evidence: Array<{ text: string; confirmed: boolean }>;
  guidance: string;
};

const SEVERITY: Record<RequirementVerdict, number> = {
  not_evidenced: 0,
  uncertain: 1,
  partially_evidenced: 2,
  evidenced: 3,
};
const IMPORTANCE: Record<RequirementAssessment["importance"], number> = {
  required: 0,
  important: 1,
  preferred: 2,
};

function actionFor(a: RequirementAssessment): { action: GapAction; alsoConsider: GapAction[] } {
  if (a.verdict === "partially_evidenced") {
    return { action: "prepare_real_example", alsoConsider: ["study_concept"] };
  }
  if (a.verdict === "uncertain") {
    return { action: "clarify_profile", alsoConsider: ["prepare_real_example"] };
  }

  // not_evidenced
  switch (a.category) {
    case "experience":
      return { action: "review_required_condition", alsoConsider: ["clarify_profile"] };
    case "responsibility":
    case "soft_skill":
      return { action: "practice_hypothetical", alsoConsider: ["clarify_profile"] };
    default:
      return {
        action: "study_concept",
        alsoConsider: ["clarify_profile", "practice_hypothetical"],
      };
  }
}

const GUIDANCE: Record<GapAction, (name: string) => string> = {
  study_concept: (name) =>
    `Your CV does not mention ${name}. If it is new to you, learn the idea well enough to explain it and say plainly that you have not used it at work.`,
  prepare_real_example: (name) =>
    `Your CV touches on ${name} without much detail. Pick one real situation from your own work and be ready to walk through it. ${HONESTY_LINE}`,
  clarify_profile: (name) =>
    `It is unclear from your CV whether you have done ${name}. If you have, say so in your CV first, in your own words. If you have not, treat it as something to study.`,
  practice_hypothetical: (name) =>
    `Nothing in your CV speaks to ${name}. If a question comes up, you can say how you would approach it, and say clearly that it is how you would, not what you did.`,
  review_required_condition: (name) =>
    `The advert asks for ${name}, and your CV does not show it. Decide whether it is a firm requirement for you to apply, and be ready to talk about it openly.`,
};

/** Cards for everything the CV does not fully evidence, most important and least covered first. */
export function buildGapCards(assessments: RequirementAssessment[]): GapCard[] {
  return assessments
    .filter((a) => a.verdict !== "evidenced")
    .map((a): GapCard => {
      const { action, alsoConsider } = actionFor(a);
      return {
        requirementId: a.requirementId,
        name: a.name,
        importance: a.importance,
        verdict: a.verdict,
        excerpt: a.excerpt,
        action,
        guidance: GUIDANCE[action](a.name),
        alsoConsider,
        evidence: a.evidence.map((e) => ({ text: e.text, confirmed: e.confirmed })),
      };
    })
    .sort(
      (x, y) =>
        IMPORTANCE[x.importance] - IMPORTANCE[y.importance] ||
        SEVERITY[x.verdict] - SEVERITY[y.verdict],
    );
}

/** What the CV does show, as things to be ready to talk about. Never without a line to point at. */
export function buildStrengthCards(assessments: RequirementAssessment[]): StrengthCard[] {
  return assessments
    .filter((a) => a.verdict === "evidenced" && a.evidence.length > 0)
    .map((a) => ({
      requirementId: a.requirementId,
      name: a.name,
      importance: a.importance,
      excerpt: a.excerpt,
      evidence: a.evidence.map((e) => ({ text: e.text, confirmed: e.confirmed })),
      guidance: `Your CV says this in your own words. Be ready to give the story behind it.`,
    }))
    .sort((x, y) => IMPORTANCE[x.importance] - IMPORTANCE[y.importance]);
}

export type HubReadiness = {
  advert: boolean;
  cv: boolean;
  /** How many claims in the CV the person has confirmed. Zero means "not reviewed yet". */
  confirmedClaims: number;
  state: "missing-job" | "missing-profile" | "needs-review" | "ready";
};

export function hubReadiness(input: {
  hasAdvert: boolean;
  hasCv: boolean;
  confirmedClaims: number;
}): HubReadiness {
  const state: HubReadiness["state"] = !input.hasAdvert
    ? "missing-job"
    : !input.hasCv
      ? "missing-profile"
      : input.confirmedClaims === 0
        ? "needs-review"
        : "ready";
  return {
    advert: input.hasAdvert,
    cv: input.hasCv,
    confirmedClaims: input.confirmedClaims,
    state,
  };
}
