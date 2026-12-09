/**
 * The rules of the usage ledger, apart from the database that enforces them.
 *
 * Every operation that costs money is reserved before it runs, committed when it
 * produced something, and refunded when it did not. The states and the legal
 * moves between them live here so the server code and the tests agree on them,
 * and so that "a failed call is not charged" is a property of a function rather
 * than of an `if` somebody remembers to write.
 *
 * Nothing here carries a document, an advert or an answer. A ledger row says
 * who asked for what, when, with which model and how much it cost — never what
 * was in it.
 */

export const USAGE_OPERATIONS = ["cv_analysis", "quiz_generation"] as const;
export type UsageOperation = (typeof USAGE_OPERATIONS)[number];

export const USAGE_STATUSES = ["reserved", "committed", "refunded"] as const;
export type UsageStatus = (typeof USAGE_STATUSES)[number];

const MOVES: Record<UsageStatus, readonly UsageStatus[]> = {
  reserved: ["committed", "refunded"],
  // Settled is settled: a committed call is not refunded later by a retry, and
  // a refunded one is not committed by a late finish.
  committed: [],
  refunded: [],
};

export function canMove(from: UsageStatus, to: UsageStatus): boolean {
  return MOVES[from].includes(to);
}

/** The month a reservation counts against, in UTC, as `2026-10`. */
export function usagePeriod(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * A limit the database can use. `Infinity` is a plan with no cap and becomes
 * "no limit"; anything else is a whole number, and zero or less means the
 * feature is not available at all and must not be reserved.
 */
export function normalizeLimit(limit: number): number | null {
  if (limit === Infinity) return null;
  if (!Number.isFinite(limit)) return 0;
  return Math.max(0, Math.floor(limit));
}

/** Prices are per million tokens, in micro-dollars, so nothing is ever a float. */
export type TokenPrice = { inputPerMillion: number; outputPerMillion: number };

/**
 * The estimated cost of one call, in whole micro-dollars (1 USD = 1,000,000).
 * Rounded up: an estimate that errs is allowed to err towards the higher number,
 * because the budget it feeds is a ceiling.
 */
export function estimateMicroUsd(
  usage: { inputTokens: number; outputTokens: number },
  price: TokenPrice,
): number {
  const input = Math.max(0, Math.floor(usage.inputTokens));
  const output = Math.max(0, Math.floor(usage.outputTokens));
  return Math.ceil((input * price.inputPerMillion + output * price.outputPerMillion) / 1_000_000);
}

/** Whether spending is allowed at all. Reads a switch, never a secret. */
export function spendingEnabled(env: { AI_SPEND_DISABLED?: string | undefined }): boolean {
  const flag = env.AI_SPEND_DISABLED?.trim().toLowerCase();
  return !(flag === "1" || flag === "true" || flag === "yes");
}
