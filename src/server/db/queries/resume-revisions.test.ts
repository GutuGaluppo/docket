import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claimRecordSchema, type ProvenanceMap } from "@/lib/resume/provenance";
import { db } from "@/server/db";
import { resumeRevisions, resumes, users } from "@/server/db/schema";
import { sampleResume } from "@/test/resume";
import { createEntry, deleteEntry } from "./applications";
import {
  attachRevisionToApplication,
  confirmResumeClaim,
  listApplicationRevisions,
  createRevision,
  createResume,
  getResumeById,
  getResumeProvenance,
  getRevision,
  listRevisions,
  restoreRevision,
  saveResumeContent,
  saveResumeProvenance,
} from "./resumes";
import { createScope } from "./scope";

/**
 * Snapshots and provenance (P1.3). Needs a throwaway database that has the
 * migrations applied:
 *   TEST_DATABASE_URL="postgresql://…" pnpm test
 * Skipped without it, like the rest of the tenant tests.
 */
const url = process.env.TEST_DATABASE_URL;

const BULLET = "experience/exp-loudly/bullets/bul-2";

describe.skipIf(!url)("snapshots and provenance", () => {
  const stamp = Date.now();
  const owner = { id: `test-rev-${stamp}`, email: `rev-${stamp}@docket.test` };
  const stranger = { id: `test-rev-x-${stamp}`, email: `rev-x-${stamp}@docket.test` };
  const ownerScope = createScope(owner.id);
  const strangerScope = createScope(stranger.id);

  let resumeId = "";
  let strangerResumeId = "";
  let strangerEntryId = "";
  let ownerEntryId = "";

  const entryInput = (company: string) => ({
    company,
    website: "",
    position: "Engineer",
    city: "Berlin",
    country: "Germany",
    notes: "",
    jobDescription: "",
    tags: [],
    benefits: [],
  });

  beforeAll(async () => {
    await db.insert(users).values([
      { id: owner.id, email: owner.email },
      { id: stranger.id, email: stranger.email },
    ]);
    resumeId = (
      await createResume(ownerScope, { title: "Mine", content: sampleResume(), source: "manual" })
    ).id;
    strangerResumeId = (
      await createResume(strangerScope, {
        title: "Theirs",
        content: sampleResume(),
        source: "manual",
      })
    ).id;
    ownerEntryId = (await createEntry(ownerScope, entryInput("Owner Co"))).id;
    strangerEntryId = (await createEntry(strangerScope, entryInput("Stranger Co"))).id;
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, owner.id));
    await db.delete(users).where(eq(users.id, stranger.id));
  });

  it("reads a row saved before provenance existed as an empty map", async () => {
    expect(await getResumeProvenance(ownerScope, resumeId)).toEqual({});
  });

  it("freezes the Master and returns the same snapshot for the same content", async () => {
    const first = await createRevision(ownerScope, {
      resumeId,
      kind: "master",
      content: sampleResume(),
    });
    expect(first).toMatchObject({ ok: true, created: true });
    const second = await createRevision(ownerScope, {
      resumeId,
      kind: "master",
      content: sampleResume(),
    });
    expect(second).toMatchObject({ ok: true, created: false });
    if (first.ok && second.ok) expect(second.revision.id).toBe(first.revision.id);
  });

  it("refuses a master snapshot whose content is not the Master", async () => {
    const other = sampleResume();
    other.summary.text = "Something I never wrote.";
    expect(await createRevision(ownerScope, { resumeId, kind: "master", content: other })).toEqual({
      ok: false,
      reason: "master_mismatch",
    });
  });

  it("leaves the Master and its original untouched by snapshots and provenance", async () => {
    const before = await getResumeById(ownerScope, resumeId);
    const derived = sampleResume();
    derived.summary.text = "A tailored summary.";
    await createRevision(ownerScope, { resumeId, kind: "derived", content: derived });
    await saveResumeProvenance(ownerScope, resumeId, {});
    const after = await getResumeById(ownerScope, resumeId);
    expect(after?.content).toEqual(before?.content);
    expect(after?.original).toEqual(before?.original);
  });

  it("does not let a stranger read, list or snapshot someone else's CV", async () => {
    const made = await createRevision(ownerScope, {
      resumeId,
      kind: "master",
      content: sampleResume(),
    });
    if (!made.ok) throw new Error(made.reason);

    expect(await getRevision(strangerScope, made.revision.id)).toBeNull();
    expect(await listRevisions(strangerScope, resumeId)).toEqual([]);
    expect(
      await createRevision(strangerScope, { resumeId, kind: "master", content: sampleResume() }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(await getResumeProvenance(strangerScope, resumeId)).toBeNull();
  });

  it("rejects an application or base snapshot that belongs to someone else", async () => {
    expect(
      await createRevision(ownerScope, {
        resumeId,
        kind: "derived",
        content: sampleResume(),
        applicationId: strangerEntryId,
      }),
    ).toEqual({ ok: false, reason: "application_not_found" });

    const theirs = await createRevision(strangerScope, {
      resumeId: strangerResumeId,
      kind: "master",
      content: sampleResume(),
    });
    if (!theirs.ok) throw new Error(theirs.reason);
    expect(
      await createRevision(ownerScope, {
        resumeId,
        kind: "derived",
        content: sampleResume(),
        baseRevisionId: theirs.revision.id,
      }),
    ).toEqual({ ok: false, reason: "base_not_found" });
  });

  it("confirms a claim on the server and refuses a forged one", async () => {
    expect(
      await confirmResumeClaim(ownerScope, resumeId, {
        key: BULLET,
        origin: "professional_experience",
      }),
    ).toEqual({ ok: true });
    const stored = await getResumeProvenance(ownerScope, resumeId);
    expect(stored?.[BULLET]?.state).toBe("user_confirmed");

    const forged: ProvenanceMap = {
      "experience/exp-loudly/bullets/bul-1": claimRecordSchema.parse({
        key: "experience/exp-loudly/bullets/bul-1",
        origin: "professional_experience",
        state: "user_confirmed",
        confirmedAt: new Date().toISOString(),
        confirmedFingerprint: "0000000000000000",
      }),
    };
    expect(await saveResumeProvenance(ownerScope, resumeId, { ...stored, ...forged })).toEqual({
      ok: false,
      reason: "forged_confirmation",
    });
    expect(
      await confirmResumeClaim(strangerScope, resumeId, {
        key: BULLET,
        origin: "professional_experience",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("lets a confirmation lapse when an edit changes the confirmed words", async () => {
    const edited = sampleResume();
    const bullet = edited.experience[0]!.bullets.find((b) => b.id === "bul-2")!;
    bullet.text = "Rewrote the subscription flow from scratch.";
    expect(await saveResumeContent(ownerScope, resumeId, edited)).toBe(true);
    const stored = await getResumeProvenance(ownerScope, resumeId);
    expect(stored?.[BULLET]?.state).toBe("source_extracted");
    expect(stored?.[BULLET]?.confirmedAt).toBeUndefined();
    // Put the original words back so the later tests see the fixture.
    await saveResumeContent(ownerScope, resumeId, sampleResume());
  });

  it("rejects a record that says confirmed without proof", async () => {
    const bare = {
      [BULLET]: { key: BULLET, origin: "professional_experience", state: "user_confirmed" },
    };
    expect(await saveResumeProvenance(ownerScope, resumeId, bare)).toMatchObject({ ok: false });
  });

  it("refuses to update a snapshot, even by the owner", async () => {
    const [row] = await db.select({ id: resumeRevisions.id }).from(resumeRevisions).limit(1);
    await expect(
      db.execute(sql`UPDATE resume_revisions SET content = '{}'::jsonb WHERE id = ${row!.id}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`UPDATE resume_revisions SET kind = 'master' WHERE id = ${row!.id}`),
    ).rejects.toThrow();
  });

  it("detaches a snapshot from a deleted application instead of blocking the delete", async () => {
    const made = await createRevision(ownerScope, {
      resumeId,
      kind: "derived",
      content: sampleResume(),
      applicationId: ownerEntryId,
    });
    if (!made.ok) throw new Error(made.reason);

    expect(await deleteEntry(ownerScope, ownerEntryId)).toBeTruthy();
    const after = await getRevision(ownerScope, made.revision.id);
    expect(after).not.toBeNull();
    expect(after?.applicationId).toBeNull();
    expect(after?.contentHash).toBe(made.revision.contentHash);
  });

  it("restores a snapshot only after freezing what is there now", async () => {
    const throwaway = await createResume(ownerScope, {
      title: "Restore me",
      content: sampleResume(),
      source: "manual",
    });
    const first = await createRevision(ownerScope, {
      resumeId: throwaway.id,
      kind: "master",
      content: sampleResume(),
    });
    if (!first.ok) throw new Error(first.reason);

    const edited = sampleResume();
    edited.summary.text = "Words written after the snapshot.";
    await saveResumeContent(ownerScope, throwaway.id, edited);

    const restored = await restoreRevision(ownerScope, first.revision.id);
    if (!restored.ok) throw new Error(restored.reason);
    expect((await getResumeById(ownerScope, throwaway.id))?.content).toEqual(sampleResume());

    // What was there before the restore can be had back.
    const safety = await getRevision(ownerScope, restored.safetyRevisionId);
    expect(safety?.content.summary.text).toBe("Words written after the snapshot.");
  });

  it("does not let a stranger restore someone else's snapshot", async () => {
    const made = await createRevision(ownerScope, {
      resumeId,
      kind: "master",
      content: sampleResume(),
    });
    if (!made.ok) throw new Error(made.reason);
    expect(await restoreRevision(strangerScope, made.revision.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("records the CV against an application once, pointing at the Master snapshot", async () => {
    const entry = await createEntry(ownerScope, entryInput("Attach Co"));
    const master = await createRevision(ownerScope, {
      resumeId,
      kind: "master",
      content: sampleResume(),
    });
    if (!master.ok) throw new Error(master.reason);
    const before = await getResumeById(ownerScope, resumeId);

    const first = await attachRevisionToApplication(ownerScope, {
      resumeId,
      applicationId: entry.id,
    });
    if (!first.ok) throw new Error(first.reason);
    expect(first.created).toBe(true);
    expect(first.revision.kind).toBe("derived");
    expect(first.revision.applicationId).toBe(entry.id);
    expect(first.revision.baseRevisionId).toBe(master.revision.id);

    const again = await attachRevisionToApplication(ownerScope, {
      resumeId,
      applicationId: entry.id,
    });
    expect(again).toMatchObject({ ok: true, created: false });
    expect(await listApplicationRevisions(ownerScope, entry.id)).toHaveLength(1);

    expect((await getResumeById(ownerScope, resumeId))?.content).toEqual(before?.content);
  });

  it("does not record a CV against someone else's application, or show their versions", async () => {
    expect(
      await attachRevisionToApplication(ownerScope, { resumeId, applicationId: strangerEntryId }),
    ).toEqual({ ok: false, reason: "application_not_found" });
    expect(
      await attachRevisionToApplication(strangerScope, {
        resumeId,
        applicationId: strangerEntryId,
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(await listApplicationRevisions(ownerScope, strangerEntryId)).toEqual([]);
  });

  it("takes the snapshots with the CV when the CV is deleted", async () => {
    const throwaway = await createResume(ownerScope, {
      title: "Throwaway",
      content: sampleResume(),
      source: "manual",
    });
    await createRevision(ownerScope, {
      resumeId: throwaway.id,
      kind: "master",
      content: sampleResume(),
    });
    await db.delete(resumes).where(eq(resumes.id, throwaway.id));
    expect(await listRevisions(ownerScope, throwaway.id)).toEqual([]);
  });
});
