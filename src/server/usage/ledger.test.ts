import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { aiUsageCounters, users } from "@/server/db/schema";
import { createScope } from "@/server/db/queries/scope";

import { commitUsage, listUsage, refundUsage, reserveUsage } from "./ledger";

/**
 * The meter, against a real database. Needs migrations applied to a throwaway
 * one: TEST_DATABASE_URL="postgresql://…" pnpm test. Skipped without it.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the usage ledger", () => {
  const stamp = Date.now();
  const user = { id: `test-usage-${stamp}`, email: `usage-${stamp}@docket.test` };
  const other = { id: `test-usage-x-${stamp}`, email: `usage-x-${stamp}@docket.test` };
  const scope = createScope(user.id);
  const otherScope = createScope(other.id);

  const used = async (id: string) =>
    (await db.select().from(aiUsageCounters).where(eq(aiUsageCounters.userId, id)))[0]?.used ?? 0;

  beforeAll(async () => {
    await db.insert(users).values([
      { id: user.id, email: user.email },
      { id: other.id, email: other.email },
    ]);
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, user.id));
    await db.delete(users).where(eq(users.id, other.id));
  });

  it("lets parallel requests take only the places that exist", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        reserveUsage(otherScope, { operation: "cv_analysis", limit: 3 }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => !r.ok && r.reason === "limit")).toHaveLength(7);
    expect(await used(other.id)).toBe(3);
    expect(await listUsage(otherScope)).toHaveLength(3);
  });

  it("refuses a plan with no allowance without touching the counter", async () => {
    expect(await reserveUsage(scope, { operation: "cv_analysis", limit: 0 })).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(await used(user.id)).toBe(0);
  });

  it("gives the place back on a refund, once", async () => {
    const reserved = await reserveUsage(scope, { operation: "cv_analysis", limit: 2 });
    if (!reserved.ok) throw new Error(reserved.reason);
    expect(await used(user.id)).toBe(1);

    expect(await refundUsage(scope, reserved.reservation)).toBe(true);
    expect(await refundUsage(scope, reserved.reservation)).toBe(false);
    expect(await used(user.id)).toBe(0);
  });

  it("keeps the place on a commit, and a later refund cannot undo it", async () => {
    const reserved = await reserveUsage(scope, { operation: "cv_analysis", limit: 2 });
    if (!reserved.ok) throw new Error(reserved.reason);

    expect(await commitUsage(scope, reserved.reservation, { model: "heuristic" })).toBe(true);
    expect(await commitUsage(scope, reserved.reservation)).toBe(false);
    expect(await refundUsage(scope, reserved.reservation)).toBe(false);
    expect(await used(user.id)).toBe(1);
  });

  it("does not let another account settle a reservation", async () => {
    const reserved = await reserveUsage(scope, { operation: "cv_analysis", limit: 5 });
    if (!reserved.ok) throw new Error(reserved.reason);
    expect(await commitUsage(otherScope, reserved.reservation)).toBe(false);
    expect(await refundUsage(otherScope, reserved.reservation)).toBe(false);
  });

  it("counts months separately", async () => {
    const reserved = await reserveUsage(scope, {
      operation: "cv_analysis",
      limit: 1,
      now: new Date("2020-01-15T00:00:00Z"),
    });
    expect(reserved.ok).toBe(true);
    const again = await reserveUsage(scope, {
      operation: "cv_analysis",
      limit: 1,
      now: new Date("2020-02-01T00:00:00Z"),
    });
    expect(again.ok).toBe(true);
  });
});
