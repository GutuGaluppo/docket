import { describe, expect, it } from "vitest";

import { sampleResume } from "@/test/resume";

import {
  confirmClaim,
  confirmedFacts,
  extractedProvenance,
  isUsableAsFact,
  recordExtracted,
  reconcile,
  stateOf,
  textFingerprint,
  validateProvenance,
  withdrawConfirmation,
  type ProvenanceMap,
} from "./provenance";
import { resumeSchema } from "./schema";
import { resumeElements } from "./target";

const BULLET = "experience/exp-loudly/bullets/bul-2";
const NOW = new Date("2026-10-29T12:00:00.000Z");
const IMPORT = { kind: "import", importId: "imp-1", page: 1 } as const;

function confirmed(map: ProvenanceMap = {}): ProvenanceMap {
  const result = confirmClaim(map, sampleResume(), {
    key: BULLET,
    origin: "professional_experience",
    now: NOW,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.map;
}

describe("what a missing record means", () => {
  it("reads an item with no record as extracted, never as confirmed", () => {
    expect(stateOf({}, BULLET)).toBe("source_extracted");
    expect(isUsableAsFact(stateOf({}, BULLET))).toBe(false);
  });

  it("lets only a confirmation be used as a fact", () => {
    expect(isUsableAsFact("user_confirmed")).toBe(true);
    for (const state of ["source_extracted", "uncertain", "not_evidenced"] as const) {
      expect(isUsableAsFact(state)).toBe(false);
    }
  });
});

describe("recording what an import found", () => {
  it("records it as extracted, with its source", () => {
    const map = recordExtracted(
      {},
      { key: BULLET, origin: "professional_experience", source: IMPORT },
    );
    expect(map[BULLET]).toMatchObject({ state: "source_extracted", source: IMPORT });
    expect(map[BULLET]?.confirmedAt).toBeUndefined();
  });

  it("does not overwrite a confirmation the person made", () => {
    const before = confirmed();
    const after = recordExtracted(before, {
      key: BULLET,
      origin: "professional_experience",
      source: IMPORT,
    });
    expect(after).toBe(before);
  });

  it("refuses a source that is not a pointer into the person's own material", () => {
    expect(() =>
      recordExtracted(
        {},
        {
          key: BULLET,
          origin: "professional_experience",
          source: { kind: "url", href: "http://169.254.169.254/" } as never,
        },
      ),
    ).toThrow();
  });
});

describe("confirming a claim", () => {
  it("stamps the confirmation with the time and the words confirmed", () => {
    const record = confirmed()[BULLET];
    expect(record).toMatchObject({
      state: "user_confirmed",
      origin: "professional_experience",
      confirmedAt: NOW.toISOString(),
    });
    const text = resumeElements(sampleResume()).find((e) => e.key === BULLET)?.text ?? "";
    expect(record?.confirmedFingerprint).toBe(textFingerprint(text));
  });

  it("keeps the source an import gave it", () => {
    const extracted = recordExtracted(
      {},
      { key: BULLET, origin: "professional_experience", source: IMPORT },
    );
    expect(confirmed(extracted)[BULLET]?.source).toEqual(IMPORT);
  });

  it("refuses an address that does not exist", () => {
    const result = confirmClaim({}, sampleResume(), {
      key: "experience/exp-loudly/bullets/bul-gone",
      origin: "professional_experience",
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "unknown_element" });
  });

  it("refuses to vouch for an empty item", () => {
    const resume = resumeSchema.parse({
      ...sampleResume(),
      experience: [
        { id: "exp-x", company: "X", role: "Y", bullets: [{ id: "bul-empty", text: "  " }] },
      ],
    });
    const result = confirmClaim({}, resume, {
      key: "experience/exp-x/bullets/bul-empty",
      origin: "professional_experience",
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses an origin that does not fit the section", () => {
    const result = confirmClaim({}, sampleResume(), {
      key: BULLET,
      origin: "certification",
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "origin_mismatch" });
  });

  it("does not mutate the map it was given", () => {
    const before: ProvenanceMap = {};
    confirmClaim(before, sampleResume(), {
      key: BULLET,
      origin: "professional_experience",
      now: NOW,
    });
    expect(before).toEqual({});
  });
});

describe("withdrawing a confirmation", () => {
  it("drops it back to extracted and removes the proof", () => {
    const record = withdrawConfirmation(confirmed(), BULLET)[BULLET];
    expect(record?.state).toBe("source_extracted");
    expect(record?.confirmedAt).toBeUndefined();
    expect(record?.confirmedFingerprint).toBeUndefined();
  });

  it("leaves an unconfirmed record alone", () => {
    const map = recordExtracted(
      {},
      { key: BULLET, origin: "professional_experience", source: IMPORT },
    );
    expect(withdrawConfirmation(map, BULLET)).toBe(map);
  });
});

describe("reconciling after an edit", () => {
  it("keeps a confirmation while the words are the same", () => {
    const map = confirmed();
    const result = reconcile(map, sampleResume());
    expect(result.lapsed).toEqual([]);
    expect(result.map[BULLET]?.state).toBe("user_confirmed");
  });

  it("lapses a confirmation when the confirmed text changes", () => {
    const resume = sampleResume();
    const element = resumeElements(resume).find((e) => e.key === BULLET);
    const edited = element!.write("Led the subscription flow and shipped it to 40 markets.");
    const result = reconcile(confirmed(), edited);
    expect(result.lapsed).toEqual([BULLET]);
    expect(result.map[BULLET]).toMatchObject({ state: "source_extracted" });
    expect(result.map[BULLET]?.confirmedAt).toBeUndefined();
  });

  it("removes the record of an element that is gone", () => {
    const resume = resumeSchema.parse({ ...sampleResume(), experience: [] });
    const result = reconcile(confirmed(), resume);
    expect(result.removed).toEqual([BULLET]);
    expect(result.map).toEqual({});
  });

  it("never raises a state", () => {
    const map = recordExtracted(
      {},
      { key: BULLET, origin: "professional_experience", source: IMPORT },
    );
    const result = reconcile(map, sampleResume());
    expect(result.map[BULLET]?.state).toBe("source_extracted");
  });
});

describe("validating a stored map", () => {
  const codes = (input: unknown, resume = sampleResume()) =>
    validateProvenance(input, resume).map((i) => i.code);

  it("accepts a map built through the functions above", () => {
    expect(codes(confirmed())).toEqual([]);
  });

  it("accepts an empty map, which is every document saved before this existed", () => {
    expect(codes({})).toEqual([]);
  });

  it("rejects what is not a map", () => {
    expect(codes(null)).toEqual(["invalid_record"]);
    expect(codes([])).toEqual(["invalid_record"]);
    expect(codes("confirmed")).toEqual(["invalid_record"]);
  });

  it("flags an id that is not in the document", () => {
    const record = confirmed()[BULLET];
    expect(
      codes({
        "experience/exp-loudly/bullets/bul-gone": {
          ...record,
          key: "experience/exp-loudly/bullets/bul-gone",
        },
      }),
    ).toEqual(["unknown_element"]);
  });

  it("flags a record filed under another record's key", () => {
    const record = confirmed()[BULLET];
    expect(codes({ "summary/text": record })).toContain("key_mismatch");
  });

  it("flags a confirmation with no proof of when or what", () => {
    const bare = { key: BULLET, origin: "professional_experience", state: "user_confirmed" };
    expect(codes({ [BULLET]: bare })).toEqual(["confirmed_without_proof"]);
  });

  it("flags proof attached to something that was never confirmed", () => {
    const record = { ...confirmed()[BULLET]!, state: "uncertain" };
    expect(codes({ [BULLET]: record })).toEqual(["proof_without_confirmation"]);
  });

  it("flags a confirmation of words that have since changed", () => {
    const element = resumeElements(sampleResume()).find((e) => e.key === BULLET);
    const edited = element!.write("Something else entirely.");
    expect(codes(confirmed(), edited)).toEqual(["stale_confirmation"]);
  });

  it("flags an extracted claim that points at no source", () => {
    const record = { key: BULLET, origin: "professional_experience", state: "source_extracted" };
    expect(codes({ [BULLET]: record })).toEqual(["extracted_without_source"]);
  });

  it("flags an origin the section cannot hold", () => {
    const record = { ...confirmed()[BULLET]!, origin: "education" };
    expect(codes({ [BULLET]: record })).toEqual(["origin_mismatch"]);
  });

  it("flags a source that is a link", () => {
    const record = {
      ...confirmed()[BULLET]!,
      source: { kind: "url", href: "https://evil.example" },
    };
    expect(codes({ [BULLET]: record })).toEqual(["invalid_record"]);
  });

  it("flags an unknown state rather than trusting it", () => {
    const record = { ...confirmed()[BULLET]!, state: "verified_by_employer" };
    expect(codes({ [BULLET]: record })).toEqual(["invalid_record"]);
  });
});

describe("contradictions inside the CV's own words", () => {
  const withExperience = (entry: Record<string, unknown>) =>
    resumeSchema.parse({
      ...sampleResume(),
      experience: [{ id: "exp-c", company: "C", role: "R", bullets: [], ...entry }],
    });

  it("flags a current role that also has an end date", () => {
    const resume = withExperience({ current: true, startDate: "2021", endDate: "2023" });
    expect(validateProvenance({}, resume)).toEqual([
      { code: "contradiction", key: "experience/exp-c" },
    ]);
  });

  it("flags a role that ends before it starts", () => {
    const resume = withExperience({ startDate: "Mar 2022", endDate: "Jan 2019" });
    expect(validateProvenance({}, resume)).toEqual([
      { code: "contradiction", key: "experience/exp-c" },
    ]);
  });

  it("flags a degree that ends before it starts", () => {
    const resume = resumeSchema.parse({
      ...sampleResume(),
      education: [
        { id: "edu-c", institution: "U", degree: "D", startDate: "2020", endDate: "2016" },
      ],
    });
    expect(validateProvenance({}, resume)).toEqual([
      { code: "contradiction", key: "education/edu-c" },
    ]);
  });

  it("does not invent a contradiction from dates it cannot read", () => {
    const resume = withExperience({ startDate: "spring", endDate: "present" });
    expect(validateProvenance({}, resume)).toEqual([]);
  });

  it("accepts a role that runs in the same year", () => {
    const resume = withExperience({ startDate: "2020", endDate: "2020" });
    expect(validateProvenance({}, resume)).toEqual([]);
  });

  it("accepts the fixture's own history", () => {
    expect(validateProvenance({}, sampleResume())).toEqual([]);
  });
});

describe("the fingerprint", () => {
  it("is stable and tells different text apart", () => {
    expect(textFingerprint("Built it")).toBe(textFingerprint("Built it"));
    expect(textFingerprint("Built it")).not.toBe(textFingerprint("Built it."));
    expect(textFingerprint("")).toHaveLength(16);
  });
});

describe("what an import records", () => {
  it("records every claim as extracted from that import, and confirms none", () => {
    const map = extractedProvenance(sampleResume(), "imp-9");
    expect(Object.keys(map)).toContain(BULLET);
    expect(Object.keys(map)).toContain("skills/skl-front");
    expect(Object.keys(map)).toContain("education/edu-1/degree");
    for (const record of Object.values(map)) {
      expect(record.state).toBe("source_extracted");
      expect(record.source).toEqual({ kind: "import", importId: "imp-9" });
    }
  });

  it("does not track names, dates or contact details", () => {
    const keys = Object.keys(extractedProvenance(sampleResume(), "imp-9"));
    expect(keys.some((k) => k.startsWith("personal"))).toBe(false);
    expect(keys.some((k) => k.endsWith("/startDate"))).toBe(false);
  });

  it("produces a map that validates against its own document", () => {
    const resume = sampleResume();
    expect(validateProvenance(extractedProvenance(resume, "imp-9"), resume)).toEqual([]);
  });
});

describe("which confirmations still hold", () => {
  it("includes a confirmation while the text is unchanged", () => {
    expect([...confirmedFacts(confirmed(), sampleResume())]).toEqual([BULLET]);
  });

  it("drops one the moment the text changes, before any reconcile", () => {
    const element = resumeElements(sampleResume()).find((e) => e.key === BULLET);
    const edited = element!.write("Different words.");
    expect(confirmedFacts(confirmed(), edited).size).toBe(0);
  });

  it("never counts an extracted record", () => {
    const map = extractedProvenance(sampleResume(), "imp-9");
    expect(confirmedFacts(map, sampleResume()).size).toBe(0);
  });
});

describe("a record never loses its source", () => {
  it("gives a confirmation with no import behind it a typed source", () => {
    expect(confirmed()[BULLET]?.source).toEqual({ kind: "typed" });
  });

  it("keeps a map valid after a confirmation lapses, so it can still be saved", () => {
    const resume = sampleResume();
    const element = resumeElements(resume).find((e) => e.key === BULLET);
    const edited = element!.write("Different words.");
    const { map } = reconcile(confirmed(), edited);
    expect(map[BULLET]?.state).toBe("source_extracted");
    expect(map[BULLET]?.source).toBeDefined();
    expect(validateProvenance(map, edited)).toEqual([]);
  });

  it("keeps a map valid after a confirmation is withdrawn", () => {
    const map = withdrawConfirmation(confirmed(), BULLET);
    expect(validateProvenance(map, sampleResume())).toEqual([]);
  });
});
