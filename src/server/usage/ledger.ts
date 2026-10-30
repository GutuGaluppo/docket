import "server-only";

import { eq } from "drizzle-orm";

import {
  normalizeLimit,
  spendingEnabled,
  usagePeriod,
  type UsageOperation,
} from "@/lib/usage/ledger";
import { db } from "@/server/db";
import { aiUsageLedger } from "@/server/db/schema";
import type { Scope } from "@/server/db/queries/scope";

import { releaseStatement, reserveStatement, settleStatement } from "./sql";

/**
 * The only door to the model's meter.
 *
 * Reserve before spending, commit what was produced, refund what was not. The
 * limit comes from the caller (the plan decides it, not the client) and the
 * idempotency key is minted here, so a request cannot choose to be counted
 * once. No function here accepts or stores a document, an advert or an answer.
 */

export type Reservation = {
  id: string;
  operation: UsageOperation;
  period: string;
};

export type ReserveResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; reason: "disabled" | "unavailable" | "limit" };

type ExecuteResult = { rows?: unknown[] } | unknown[];

function rowsOf(result: ExecuteResult): Array<Record<string, unknown>> {
  const rows = Array.isArray(result) ? result : (result.rows ?? []);
  return rows as Array<Record<string, unknown>>;
}

export async function reserveUsage(
  scope: Scope,
  input: { operation: UsageOperation; limit: number; now?: Date },
): Promise<ReserveResult> {
  if (!spendingEnabled({ AI_SPEND_DISABLED: process.env.AI_SPEND_DISABLED }))
    return { ok: false, reason: "disabled" };

  const limit = normalizeLimit(input.limit);
  if (limit === 0) return { ok: false, reason: "unavailable" };

  const period = usagePeriod(input.now ?? new Date());
  const id = crypto.randomUUID();
  const idempotencyKey = `${scope.userId}:${input.operation}:${id}`;

  const [row] = rowsOf(
    (await db.execute(
      reserveStatement({
        id,
        userId: scope.userId,
        operation: input.operation,
        period,
        idempotencyKey,
        limit,
      }),
    )) as ExecuteResult,
  );

  if (!row || Number(row.bumped) === 0) return { ok: false, reason: "limit" };

  if (Number(row.inserted) === 0) {
    // The counter moved but no row was written: give the place back rather than
    // charge for something that has no record.
    await db.execute(
      releaseStatement({ userId: scope.userId, operation: input.operation, period }),
    );
    return { ok: false, reason: "limit" };
  }

  return { ok: true, reservation: { id, operation: input.operation, period } };
}

/** The reservation produced something. Idempotent: settling twice is a no-op. */
export async function commitUsage(
  scope: Scope,
  reservation: Reservation,
  usage: {
    model?: string | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
    microUsd?: number | null;
  } = {},
): Promise<boolean> {
  const rows = rowsOf(
    (await db.execute(
      settleStatement({
        id: reservation.id,
        userId: scope.userId,
        to: "committed",
        model: usage.model ?? null,
        inputTokens: usage.inputTokens ?? null,
        outputTokens: usage.outputTokens ?? null,
        microUsd: usage.microUsd ?? null,
      }),
    )) as ExecuteResult,
  );
  return rows.length > 0;
}

/**
 * The call failed or was cancelled before it produced anything. Gives the place
 * back only if this call is the one that settled the reservation, so a refund
 * that races a commit, or runs twice, cannot hand back a place twice.
 */
export async function refundUsage(scope: Scope, reservation: Reservation): Promise<boolean> {
  const rows = rowsOf(
    (await db.execute(
      settleStatement({
        id: reservation.id,
        userId: scope.userId,
        to: "refunded",
        model: null,
        inputTokens: null,
        outputTokens: null,
        microUsd: null,
      }),
    )) as ExecuteResult,
  );
  if (rows.length === 0) return false;

  await db.execute(
    releaseStatement({
      userId: scope.userId,
      operation: reservation.operation,
      period: reservation.period,
    }),
  );
  return true;
}

/** For tests and reconciliation: the ledger rows of one account, newest first. */
export async function listUsage(scope: Scope) {
  return db.select().from(aiUsageLedger).where(eq(aiUsageLedger.userId, scope.userId));
}
