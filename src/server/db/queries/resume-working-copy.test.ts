import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { resumeRevisions, resumes, users } from "@/server/db/schema";
import { sampleResume } from "@/test/resume";
import {
  createResume,
  createWorkingCopy,
  deleteResume,
  getResumeById,
  previewPromotion,
  promoteWorkingCopy,
  saveResumeContent,
} from "./resumes";
import { createScope } from "./scope";

/**
 * Working copies and Promote to Master. Needs a throwaway database with the
 * migrations applied (0012 adds the two columns this relies on):
 *   pnpm test:db
 * Skipped without TEST_DATABASE_URL, like the rest of the tenant tests.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("working copies and promotion", () => {
  const stamp = Date.now();
  const owner = { id: `test-wc-${stamp}`, email: `wc-${stamp}@docket.test` };
  const stranger = { id: `test-wc-x-${stamp}`, email: `wc-x-${stamp}@docket.test` };
  const ownerScope = createScope(owner.id);
  const strangerScope = createScope(stranger.id);

  let masterId = "";
  let strangerMasterId = "";

  beforeAll(async () => {
    await db.insert(users).values([
      { id: owner.id, email: owner.email },
      { id: stranger.id, email: stranger.email },
    ]);
    masterId = (
      await createResume(ownerScope, { title: "Mine", content: sampleResume(), source: "manual" })
    ).id;
    strangerMasterId = (
      await createResume(strangerScope, { title: "Theirs", content: sampleResume() })
    ).id;
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, owner.id));
    await db.delete(users).where(eq(users.id, stranger.id));
  });

  it("makes a copy that keeps the original's ids and points at it", async () => {
    const copy = await createWorkingCopy(ownerScope, masterId, { title: "Mine · Acme" });
    expect(copy).not.toBeNull();
    expect(copy!.parentResumeId).toBe(masterId);
    expect(copy!.source).toBe("tailored");
    expect(copy!.baseContentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(copy!.content.experience[0]!.id).toBe(sampleResume().experience[0]!.id);
  });

  it("refuses to copy somebody else's CV", async () => {
    expect(await createWorkingCopy(strangerScope, masterId, { title: "Stolen" })).toBeNull();
  });

  it("says there is nothing to promote when the copy is unchanged", async () => {
    const copy = (await createWorkingCopy(ownerScope, masterId, { title: "Same" }))!;
    expect(await previewPromotion(ownerScope, copy.id)).toEqual({
      ok: false,
      reason: "nothing_to_promote",
    });
  });

  it("promotes: freezes the Master first, writes the copy's content, leaves original alone", async () => {
    const copy = (await createWorkingCopy(ownerScope, masterId, { title: "Edited" }))!;
    const edited = structuredClone(copy.content);
    edited.summary.text = "Rewritten for this advert.";
    await saveResumeContent(ownerScope, copy.id, edited);

    const before = (await getResumeById(ownerScope, masterId))!;
    const preview = await previewPromotion(ownerScope, copy.id);
    expect(preview).toMatchObject({ ok: true });
    if (preview.ok) expect(preview.changes).toHaveLength(1);

    const result = await promoteWorkingCopy(ownerScope, copy.id);
    expect(result).toMatchObject({ ok: true, parentId: masterId, changes: 1 });

    const after = (await getResumeById(ownerScope, masterId))!;
    expect(after.content.summary.text).toBe("Rewritten for this advert.");
    expect(after.original).toEqual(before.original);

    if (result.ok) {
      const [snapshot] = await db
        .select({ kind: resumeRevisions.kind, content: resumeRevisions.content })
        .from(resumeRevisions)
        .where(eq(resumeRevisions.id, result.snapshotId));
      expect(snapshot?.kind).toBe("master");
      expect((snapshot?.content as typeof before.content).summary.text).toBe(
        before.content.summary.text,
      );
    }

    // Starting from the new Master now, so a second promote has nothing to do.
    expect(await promoteWorkingCopy(ownerScope, copy.id)).toEqual({
      ok: false,
      reason: "nothing_to_promote",
    });
  });

  it("refuses when the Master was edited after the copy was made", async () => {
    const master = (await getResumeById(ownerScope, masterId))!;
    const copy = (await createWorkingCopy(ownerScope, masterId, { title: "Stale" }))!;
    const edited = structuredClone(copy.content);
    edited.summary.text = "Copy edit.";
    await saveResumeContent(ownerScope, copy.id, edited);

    const moved = structuredClone(master.content);
    moved.summary.text = "Master edited meanwhile.";
    await saveResumeContent(ownerScope, masterId, moved);

    expect(await promoteWorkingCopy(ownerScope, copy.id)).toEqual({
      ok: false,
      reason: "master_changed",
    });
    expect((await getResumeById(ownerScope, masterId))!.content.summary.text).toBe(
      "Master edited meanwhile.",
    );
  });

  it("will not let another account preview or promote it", async () => {
    const copy = (await createWorkingCopy(ownerScope, masterId, { title: "Private" }))!;
    expect(await previewPromotion(strangerScope, copy.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await promoteWorkingCopy(strangerScope, copy.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("ignores a parent that belongs to somebody else", async () => {
    // A row forged to point at another account's CV, as only a bug or a direct
    // write could make it. Promotion must not reach the parent through it.
    const [forged] = await db
      .insert(resumes)
      .values({
        userId: stranger.id,
        title: "Forged",
        content: sampleResume(),
        original: sampleResume(),
        parentResumeId: masterId,
        baseContentHash: "x",
      })
      .returning({ id: resumes.id });

    const before = (await getResumeById(ownerScope, masterId))!;
    expect(await previewPromotion(strangerScope, forged!.id)).toEqual({
      ok: false,
      reason: "not_a_copy",
    });
    expect(await promoteWorkingCopy(strangerScope, forged!.id)).toEqual({
      ok: false,
      reason: "not_a_copy",
    });
    expect((await getResumeById(ownerScope, masterId))!.content).toEqual(before.content);
    expect(strangerMasterId).not.toBe("");
  });

  it("becomes an ordinary CV when its original is deleted", async () => {
    const parent = await createResume(ownerScope, {
      title: "Short-lived",
      content: sampleResume(),
    });
    const copy = (await createWorkingCopy(ownerScope, parent.id, { title: "Orphan-to-be" }))!;
    expect(await deleteResume(ownerScope, parent.id)).toBe(true);
    expect((await getResumeById(ownerScope, copy.id))!.parentResumeId).toBeNull();
  });
});
