import { sql, type SQL } from "drizzle-orm";

/**
 * The three statements the ledger runs, each a single round trip.
 *
 * Over Neon's HTTP driver there is no transaction to hold between two
 * statements, so every guarantee has to live inside one. A data-modifying CTE
 * runs as one statement, and the counter's `ON CONFLICT … WHERE used < limit`
 * takes a row lock: two requests for the last place are serialised on it, and
 * the second one's update matches no row.
 */

export type ReserveParams = {
  id: string;
  userId: string;
  operation: string;
  period: string;
  idempotencyKey: string;
  /** Null for no limit. Never 0: the caller refuses that before it gets here. */
  limit: number | null;
};

/**
 * Takes one place and records it, or does neither.
 *
 * The counter goes first and the ledger row is inserted only from the counter's
 * result, so a refused reservation leaves no row behind. `bumped`/`inserted`
 * say which of the two happened: bumped without inserted means the key was
 * already in the ledger, and the caller gives the place back.
 */
export function reserveStatement(p: ReserveParams): SQL {
  const cap = p.limit === null ? sql`NULL::int` : sql`${p.limit}::int`;
  return sql`
    WITH bump AS (
      INSERT INTO ai_usage_counters (user_id, period, operation, used)
      VALUES (${p.userId}, ${p.period}, ${p.operation}, 1)
      ON CONFLICT (user_id, period, operation)
      DO UPDATE SET used = ai_usage_counters.used + 1
      WHERE ${cap} IS NULL OR ai_usage_counters.used < ${cap}
      RETURNING used
    ), ins AS (
      INSERT INTO ai_usage_ledger (id, user_id, operation, period, idempotency_key, status)
      SELECT ${p.id}, ${p.userId}, ${p.operation}, ${p.period}, ${p.idempotencyKey}, 'reserved'
      FROM bump
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING id
    )
    SELECT (SELECT count(*) FROM bump)::int AS bumped,
           (SELECT count(*) FROM ins)::int AS inserted
  `;
}

/** Gives one place back. Never goes below zero. */
export function releaseStatement(p: { userId: string; operation: string; period: string }): SQL {
  return sql`
    UPDATE ai_usage_counters SET used = GREATEST(used - 1, 0)
    WHERE user_id = ${p.userId} AND period = ${p.period} AND operation = ${p.operation}
  `;
}

/**
 * Settles a reservation: only a `reserved` row moves, so a second settle, or a
 * commit racing a refund, changes nothing and returns no row.
 */
export function settleStatement(p: {
  id: string;
  userId: string;
  to: "committed" | "refunded";
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  microUsd: number | null;
}): SQL {
  return sql`
    UPDATE ai_usage_ledger
    SET status = ${p.to}, settled_at = now(),
        model = ${p.model}, input_tokens = ${p.inputTokens},
        output_tokens = ${p.outputTokens}, micro_usd = ${p.microUsd}
    WHERE id = ${p.id} AND user_id = ${p.userId} AND status = 'reserved'
    RETURNING period, operation
  `;
}
