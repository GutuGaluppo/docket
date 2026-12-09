import { describe, expect, it } from "vitest";

import { sampleResume } from "@/test/resume";

import { confirmClaim, type ProvenanceMap } from "./provenance";
import { canonicalJson, newConfirmations } from "./revision";

const BULLET = "experience/exp-loudly/bullets/bul-2";
const NOW = new Date("2026-10-30T09:00:00.000Z");

function confirmed(at: Date = NOW): ProvenanceMap {
  const result = confirmClaim({}, sampleResume(), {
    key: BULLET,
    origin: "professional_experience",
    now: at,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.map;
}

describe("canonical JSON", () => {
  it("does not depend on key order, at any depth", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: 2 }, b: 1 }),
    );
  });

  it("keeps the order of arrays, because the order of bullets is content", () => {
    expect(canonicalJson({ a: [1, 2] })).not.toBe(canonicalJson({ a: [2, 1] }));
  });

  it("tells different documents apart", () => {
    const changed = sampleResume();
    changed.summary.text += "!";
    expect(canonicalJson(changed)).not.toBe(canonicalJson(sampleResume()));
  });

  it("ignores undefined fields, as JSON storage would", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
  });
});

describe("new confirmations", () => {
  it("finds none when nothing changed", () => {
    expect(newConfirmations(confirmed(), confirmed())).toEqual([]);
  });

  it("finds a confirmation that was not stored", () => {
    expect(newConfirmations({}, confirmed())).toEqual([BULLET]);
  });

  it("finds a confirmation whose proof was rewritten", () => {
    const later = confirmed(new Date("2026-11-01T00:00:00.000Z"));
    expect(newConfirmations(confirmed(), later)).toEqual([BULLET]);
  });

  it("does not count a record that is not confirmed", () => {
    const extracted: ProvenanceMap = {
      [BULLET]: {
        key: BULLET,
        origin: "professional_experience",
        state: "source_extracted",
        source: { kind: "typed" },
      },
    };
    expect(newConfirmations({}, extracted)).toEqual([]);
  });

  it("lets a stored confirmation be dropped, which only makes the map more cautious", () => {
    expect(newConfirmations(confirmed(), {})).toEqual([]);
  });
});
