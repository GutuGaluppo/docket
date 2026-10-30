import { describe, expect, it } from "vitest";

import { canMove, estimateMicroUsd, normalizeLimit, spendingEnabled, usagePeriod } from "./ledger";

describe("moving between states", () => {
  it("lets a reservation be committed or refunded", () => {
    expect(canMove("reserved", "committed")).toBe(true);
    expect(canMove("reserved", "refunded")).toBe(true);
  });

  it("treats a settled reservation as final", () => {
    for (const to of ["reserved", "committed", "refunded"] as const) {
      expect(canMove("committed", to)).toBe(false);
      expect(canMove("refunded", to)).toBe(false);
    }
  });
});

describe("the period", () => {
  it("is the UTC month, zero padded", () => {
    expect(usagePeriod(new Date("2026-03-05T12:00:00Z"))).toBe("2026-03");
    expect(usagePeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  });

  it("rolls over at UTC midnight, not local midnight", () => {
    expect(usagePeriod(new Date("2026-10-31T23:59:59.999Z"))).toBe("2026-10");
    expect(usagePeriod(new Date("2026-11-01T00:00:00.000Z"))).toBe("2026-11");
  });
});

describe("limits", () => {
  it("turns an unlimited plan into no limit", () => {
    expect(normalizeLimit(Infinity)).toBeNull();
  });

  it("keeps whole numbers and floors the rest", () => {
    expect(normalizeLimit(3)).toBe(3);
    expect(normalizeLimit(2.9)).toBe(2);
  });

  it("reads zero, negatives and nonsense as not available", () => {
    expect(normalizeLimit(0)).toBe(0);
    expect(normalizeLimit(-4)).toBe(0);
    expect(normalizeLimit(Number.NaN)).toBe(0);
    expect(normalizeLimit(-Infinity)).toBe(0);
  });
});

describe("cost estimates", () => {
  const price = { inputPerMillion: 250_000, outputPerMillion: 2_000_000 };

  it("is in whole micro-dollars", () => {
    const cost = estimateMicroUsd({ inputTokens: 1_000, outputTokens: 500 }, price);
    expect(Number.isInteger(cost)).toBe(true);
    expect(cost).toBe(1_250);
  });

  it("rounds up, so the ceiling is never undercounted", () => {
    expect(estimateMicroUsd({ inputTokens: 1, outputTokens: 0 }, price)).toBe(1);
  });

  it("ignores negative and fractional token counts", () => {
    expect(estimateMicroUsd({ inputTokens: -5, outputTokens: -5 }, price)).toBe(0);
    expect(estimateMicroUsd({ inputTokens: 10.9, outputTokens: 0 }, price)).toBe(
      estimateMicroUsd({ inputTokens: 10, outputTokens: 0 }, price),
    );
  });
});

describe("the spending switch", () => {
  it("is on unless it is switched off", () => {
    expect(spendingEnabled({})).toBe(true);
    expect(spendingEnabled({ AI_SPEND_DISABLED: "0" })).toBe(true);
    expect(spendingEnabled({ AI_SPEND_DISABLED: "" })).toBe(true);
  });

  it("goes off for the usual spellings", () => {
    for (const value of ["1", "true", "TRUE", " yes "]) {
      expect(spendingEnabled({ AI_SPEND_DISABLED: value })).toBe(false);
    }
  });
});
