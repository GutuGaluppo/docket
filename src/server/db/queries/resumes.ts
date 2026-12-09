import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { importResultSchema, type ResumeImportResult } from "@/lib/resume/import";
import {
  claimRecordSchema,
  confirmClaim,
  reconcile,
  validateProvenance,
  type ClaimOrigin,
  type ProvenanceMap,
  type SourceRef,
} from "@/lib/resume/provenance";
import {
  diffResumes,
  promotionRefusal,
  type LineChange,
  type PromotionRefusal,
} from "@/lib/resume/promotion";
import { canonicalJson, newConfirmations, type RevisionKind } from "@/lib/resume/revision";
import { parseResume, type Resume } from "@/lib/resume/schema";
import { analysisSchema, resumeChangeSchema } from "@/lib/tailoring/schema";
import type { ResumeChange, TailoringAnalysis } from "@/lib/tailoring/types";
import { db } from "@/server/db";
import {
  applications,
  resumeAnalyses,
  resumeChanges,
  resumeImports,
  resumeRevisions,
  resumes,
  users,
} from "@/server/db/schema";
import type { Scope } from "@/server/db/queries/scope";

/**
 * The only place the tailoring tables are touched.
 *
 * Two things are worth stating about the JSON columns. They are validated on
 * the way out, not only on the way in: a document written by an older version
 * of the schema must not reach a component as an unchecked shape, and a row
 * that fails to parse is treated as absent rather than crashing the page a
 * person keeps their CV on. And they are read whole, because that is how the
 * editor uses them — nothing here queries inside a document.
 */

export type ResumeSource = "pdf" | "manual" | "duplicate" | "tailored";

const RESUME_SOURCES: readonly string[] = ["pdf", "manual", "duplicate", "tailored"];

export type ResumeRecord = {
  id: string;
  title: string;
  source: ResumeSource;
  originalFileName: string | null;
  content: Resume;
  original: Resume;
  /** Set on a working copy: the document it can be promoted into. */
  parentResumeId: string | null;
  /** The parent's content hash when the copy was made. */
  baseContentHash: string | null;
  updatedAt: Date;
  lastUsedAt: Date | null;
};

export type AnalysisRecord = {
  id: string;
  resumeId: string;
  applicationId: string | null;
  jobDescription: string;
  /** The two documents as they were when this ran. See lib/tailoring/fingerprint. */
  resumeFingerprint: string;
  jobFingerprint: string;
  /** And what read them: the algorithm, and the instructions. */
  scoringVersion: string;
  promptVersion: string;
  analysis: TailoringAnalysis;
  createdAt: Date;
};

const RESUME_COLUMNS = {
  id: resumes.id,
  title: resumes.title,
  source: resumes.source,
  originalFileName: resumes.originalFileName,
  content: resumes.content,
  original: resumes.original,
  parentResumeId: resumes.parentResumeId,
  baseContentHash: resumes.baseContentHash,
  updatedAt: resumes.updatedAt,
  lastUsedAt: resumes.lastUsedAt,
} as const;

function toRecord(row: {
  id: string;
  title: string;
  source: string;
  originalFileName: string | null;
  content: unknown;
  original: unknown;
  parentResumeId: string | null;
  baseContentHash: string | null;
  updatedAt: Date;
  lastUsedAt: Date | null;
}): ResumeRecord | null {
  const content = parseResume(row.content);
  if (!content) return null;
  return {
    id: row.id,
    title: row.title,
    source: (RESUME_SOURCES.includes(row.source) ? row.source : "manual") as ResumeSource,
    originalFileName: row.originalFileName,
    content,
    original: parseResume(row.original) ?? content,
    parentResumeId: row.parentResumeId,
    baseContentHash: row.baseContentHash,
    updatedAt: row.updatedAt,
    lastUsedAt: row.lastUsedAt,
  };
}

/**
 * The CV the editor opens on.
 *
 * The pointer on the account decides, and the most recently touched document is
 * the fallback for an account that has never chosen — which is every account
 * that had one CV before there was a library. A pointer at a document that is
 * gone reads as no pointer at all, so deleting the active CV lands on the empty
 * state rather than on somebody else's row.
 */
export async function getResume(scope: Scope): Promise<ResumeRecord | null> {
  const [account] = await db
    .select({ activeResumeId: users.activeResumeId })
    .from(users)
    .where(eq(users.id, scope.userId))
    .limit(1);

  if (account?.activeResumeId) {
    const chosen = await getResumeById(scope, account.activeResumeId);
    if (chosen) return chosen;
  }

  const rows = await db
    .select(RESUME_COLUMNS)
    .from(resumes)
    .where(scope.owned(resumes.userId))
    .orderBy(desc(resumes.updatedAt))
    .limit(2);

  // With nothing chosen, one document is unambiguous and several are not.
  // Opening the most recent of several would be a silent choice, and section 18
  // is explicit that switching documents is never something to do quietly — so
  // an account that has just deleted the one it was using lands on the library.
  return rows.length === 1 ? toRecord(rows[0]!) : null;
}

export async function getResumeById(scope: Scope, id: string): Promise<ResumeRecord | null> {
  const [row] = await db
    .select(RESUME_COLUMNS)
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, id)))
    .limit(1);

  return row ? toRecord(row) : null;
}

/**
 * Points the editor at one document. Null clears it, which is what deleting the
 * active CV does — the empty state is a legitimate place to be.
 */
export async function setActiveResume(scope: Scope, id: string | null): Promise<boolean> {
  if (id) {
    const owned = await getResumeById(scope, id);
    if (!owned) return false;
  }

  await db.update(users).set({ activeResumeId: id }).where(eq(users.id, scope.userId));

  return true;
}

export async function createResume(
  scope: Scope,
  input: {
    title: string;
    content: Resume;
    source?: ResumeSource;
    originalFileName?: string | null;
  },
): Promise<ResumeRecord> {
  const [row] = await db
    .insert(resumes)
    .values({
      userId: scope.userId,
      title: input.title,
      source: input.source ?? "manual",
      originalFileName: input.originalFileName ?? null,
      content: input.content,
      // The document as it arrived. Never written again — see the schema.
      original: input.content,
    })
    .returning(RESUME_COLUMNS);

  return toRecord(row!)!;
}

/** A copy that shares nothing with what it was copied from. */
export async function duplicateResume(
  scope: Scope,
  id: string,
  input: { title: string; content: Resume },
): Promise<ResumeRecord | null> {
  const owned = await getResumeById(scope, id);
  if (!owned) return null;

  const [row] = await db
    .insert(resumes)
    .values({
      userId: scope.userId,
      title: input.title,
      source: "duplicate",
      originalFileName: owned.originalFileName,
      content: input.content,
      original: input.content,
    })
    .returning(RESUME_COLUMNS);

  return toRecord(row!)!;
}

const contentHash = (content: Resume) =>
  createHash("sha256").update(canonicalJson(content)).digest("hex");

/**
 * A working copy of a CV, made to be tailored and, if the person agrees,
 * promoted back.
 *
 * Unlike a plain duplicate it keeps the original's ids and its provenance. Ids,
 * because promoting writes the copy's content into the original and the original's
 * readings and confirmations are addressed by id; a copy that re-minted them
 * would orphan all of it. Provenance, because what the person vouched for on the
 * original is still theirs on the copy (and lapses on the copy exactly as it
 * would on the original, the moment the words change). A recommendation aimed at
 * one document cannot resolve against the other all the same: readings are
 * stored against the document they were made for.
 */
export async function createWorkingCopy(
  scope: Scope,
  parentId: string,
  input: { title: string },
): Promise<ResumeRecord | null> {
  const parent = await getResumeById(scope, parentId);
  if (!parent) return null;

  const [stored] = await db
    .select({ provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, parent.id)))
    .limit(1);

  const [row] = await db
    .insert(resumes)
    .values({
      userId: scope.userId,
      title: input.title,
      source: "tailored",
      originalFileName: parent.originalFileName,
      content: parent.content,
      original: parent.original,
      provenance: stored?.provenance ?? {},
      parentResumeId: parent.id,
      baseContentHash: contentHash(parent.content),
    })
    .returning(RESUME_COLUMNS);

  return toRecord(row!);
}

/**
 * The copy already made from this document for this advert, so a second Tailor
 * on the same entry works on the same copy instead of starting another. Found
 * through the readings: a copy belongs to an advert once something has been read
 * against it. A pasted advert has no entry to match, so it always gets a new one.
 */
export async function findWorkingCopy(
  scope: Scope,
  parentId: string,
  applicationId: string,
): Promise<ResumeRecord | null> {
  const [row] = await db
    .select(RESUME_COLUMNS)
    .from(resumes)
    .innerJoin(resumeAnalyses, eq(resumeAnalyses.resumeId, resumes.id))
    .where(
      scope.owned(
        resumes.userId,
        eq(resumes.parentResumeId, parentId),
        eq(resumeAnalyses.applicationId, applicationId),
      ),
    )
    .orderBy(desc(resumes.updatedAt))
    .limit(1);
  return row ? toRecord(row) : null;
}

export type PromotionPreview =
  | { ok: true; copy: ResumeRecord; parent: ResumeRecord; changes: LineChange[] }
  | { ok: false; reason: PromotionRefusal | "not_found" };

/** What promoting this copy would do, or why it cannot be done. Reads only. */
export async function previewPromotion(scope: Scope, copyId: string): Promise<PromotionPreview> {
  const copy = await getResumeById(scope, copyId);
  if (!copy) return { ok: false, reason: "not_found" };
  // The parent is looked up through the same owner check, so a parent id that
  // belongs to somebody else resolves to nothing.
  const parent = copy.parentResumeId ? await getResumeById(scope, copy.parentResumeId) : null;
  if (!parent) return { ok: false, reason: "not_a_copy" };

  const changes = diffResumes(parent.content, copy.content);
  const refusal = promotionRefusal({
    hasParent: true,
    baseContentHash: copy.baseContentHash,
    masterContentHash: contentHash(parent.content),
    changes: changes.length,
  });
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, copy, parent, changes };
}

/**
 * Makes a copy's content the Master's.
 *
 * The Master as it stands is frozen first, and the write is refused if that
 * fails — an unrecoverable replacement is worse than a refused one. `original`
 * (what was first imported) is not touched. Provenance is not carried over: the
 * Master keeps its own, and `saveResumeContent` lets any claim whose words just
 * changed lapse, so nothing the copy wrote becomes vouched-for by being promoted.
 */
export async function promoteWorkingCopy(
  scope: Scope,
  copyId: string,
): Promise<
  | { ok: true; parentId: string; snapshotId: string; changes: number }
  | { ok: false; reason: PromotionRefusal | "not_found" | "snapshot_failed" }
> {
  const preview = await previewPromotion(scope, copyId);
  if (!preview.ok) return preview;
  const { copy, parent, changes } = preview;

  const frozen = await createRevision(scope, {
    resumeId: parent.id,
    kind: "master",
    content: parent.content,
    provenance: (await getResumeProvenance(scope, parent.id)) ?? {},
  });
  if (!frozen.ok) return { ok: false, reason: "snapshot_failed" };

  const saved = await saveResumeContent(scope, parent.id, copy.content);
  if (!saved) return { ok: false, reason: "not_found" };

  // The copy now starts from the new Master, so promoting again with nothing
  // new says so instead of reporting the Master as changed under it.
  await db
    .update(resumes)
    .set({ baseContentHash: contentHash(copy.content) })
    .where(scope.owned(resumes.userId, eq(resumes.id, copy.id)));

  return { ok: true, parentId: parent.id, snapshotId: frozen.revision.id, changes: changes.length };
}

/**
 * Permanent, and everything that belonged to this document alone goes with it:
 * its readings, its change history and the file it was imported from all
 * cascade from this row. What is shared with anything else — the entries in the
 * register the readings pointed at — is not touched.
 */
export async function deleteResume(scope: Scope, id: string): Promise<boolean> {
  // The pointer goes first: a row deleted while the account still names it
  // would leave the editor holding an address with nothing behind it.
  await db
    .update(users)
    .set({ activeResumeId: null })
    .where(and(eq(users.id, scope.userId), eq(users.activeResumeId, id)));

  const removed = await db
    .delete(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, id)))
    .returning({ id: resumes.id });

  return removed.length > 0;
}

/** Records that a document was read against an advert. */
export async function markResumeUsed(scope: Scope, id: string): Promise<void> {
  await db
    .update(resumes)
    .set({ lastUsedAt: new Date() })
    .where(scope.owned(resumes.userId, eq(resumes.id, id)));
}

/** Writes the working document. The original column is deliberately untouched. */
export async function saveResumeContent(
  scope: Scope,
  id: string,
  content: Resume,
): Promise<boolean> {
  const updated = await db
    .update(resumes)
    .set({ content, updatedAt: new Date() })
    .where(scope.owned(resumes.userId, eq(resumes.id, id)))
    .returning({ id: resumes.id, provenance: resumes.provenance });

  const row = updated[0];
  if (!row) return false;

  // An edit can change the words a person vouched for. The confirmation lapses
  // with the words, in the same request, instead of waiting for the next read.
  const stored = toProvenance(row.provenance);
  if (Object.keys(stored).length > 0) {
    const { map, lapsed, removed } = reconcile(stored, content);
    if (lapsed.length > 0 || removed.length > 0) {
      await db
        .update(resumes)
        .set({ provenance: map })
        .where(scope.owned(resumes.userId, eq(resumes.id, id)));
    }
  }
  return true;
}

/**
 * Reads a pasted CV over a document, replacing the original copy along with it.
 *
 * The one write in this module that touches `original`, and the reason it is a
 * function of its own rather than an argument to `saveResumeContent`: that
 * column is the copy every applied change is recoverable back to, so a path
 * that overwrites it has to be visible at the call site. The caller is
 * responsible for refusing when the document holds anything — an empty document
 * never "arrived", so there is nothing to preserve a copy of.
 */
export async function replaceResumeDocument(
  scope: Scope,
  id: string,
  content: Resume,
): Promise<boolean> {
  const updated = await db
    .update(resumes)
    // A replaced document is a different document: nothing said about the old
    // one carries over.
    .set({ content, original: content, provenance: {}, updatedAt: new Date() })
    .where(scope.owned(resumes.userId, eq(resumes.id, id)))
    .returning({ id: resumes.id });

  return updated.length > 0;
}

export async function renameResume(scope: Scope, id: string, title: string): Promise<boolean> {
  const updated = await db
    .update(resumes)
    .set({ title, updatedAt: new Date() })
    .where(scope.owned(resumes.userId, eq(resumes.id, id)))
    .returning({ id: resumes.id });

  return updated.length > 0;
}

/**
 * The library: every CV this account holds, with what it takes to tell them
 * apart, and nothing it takes to render one.
 *
 * The documents themselves are deliberately not selected. A library of eight
 * CVs is eight structured documents, and the screen showing their names has no
 * use for a single bullet of any of them.
 */
export type LibraryEntry = {
  id: string;
  title: string;
  source: ResumeSource;
  originalFileName: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
  active: boolean;
  /** How many adverts this CV has been read against. */
  comparisons: number;
  /** The most recent reading, when there is one. */
  latest: {
    score: number | null;
    company: string | null;
    position: string | null;
    at: Date;
  } | null;
};

export async function listResumes(scope: Scope): Promise<LibraryEntry[]> {
  const [account] = await db
    .select({ activeResumeId: users.activeResumeId })
    .from(users)
    .where(eq(users.id, scope.userId))
    .limit(1);

  const rows = await db
    .select({
      id: resumes.id,
      title: resumes.title,
      source: resumes.source,
      originalFileName: resumes.originalFileName,
      createdAt: resumes.createdAt,
      updatedAt: resumes.updatedAt,
      lastUsedAt: resumes.lastUsedAt,
    })
    .from(resumes)
    .where(scope.owned(resumes.userId))
    .orderBy(desc(resumes.updatedAt))
    .limit(100);

  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);

  const counted = await db
    .select({ resumeId: resumeAnalyses.resumeId, total: sql<number>`count(*)::int` })
    .from(resumeAnalyses)
    .where(scope.owned(resumeAnalyses.userId, inArray(resumeAnalyses.resumeId, ids)))
    .groupBy(resumeAnalyses.resumeId);

  const readings = await db
    .select({
      resumeId: resumeAnalyses.resumeId,
      createdAt: resumeAnalyses.createdAt,
      result: resumeAnalyses.result,
      company: applications.company,
      position: applications.position,
    })
    .from(resumeAnalyses)
    .leftJoin(applications, eq(applications.id, resumeAnalyses.applicationId))
    .where(scope.owned(resumeAnalyses.userId, inArray(resumeAnalyses.resumeId, ids)))
    .orderBy(desc(resumeAnalyses.createdAt))
    .limit(200);

  const comparisons = new Map(counted.map((row) => [row.resumeId, row.total]));
  const latest = new Map<string, LibraryEntry["latest"]>();

  for (const reading of readings) {
    if (latest.has(reading.resumeId)) continue;
    const parsed = analysisSchema.safeParse(reading.result);
    latest.set(reading.resumeId, {
      score: parsed.success ? parsed.data.jobMatch.overallScore : null,
      company: reading.company,
      position: reading.position,
      at: reading.createdAt,
    });
  }

  const activeId =
    account?.activeResumeId && ids.includes(account.activeResumeId)
      ? account.activeResumeId
      : rows.length === 1
        ? rows[0]!.id
        : null;

  return rows.map((row) => ({
    ...row,
    source: (RESUME_SOURCES.includes(row.source) ? row.source : "manual") as ResumeSource,
    active: row.id === activeId,
    comparisons: comparisons.get(row.id) ?? 0,
    latest: latest.get(row.id) ?? null,
  }));
}

/* -------------------------------------------------------------------------- */

const ANALYSIS_COLUMNS = {
  id: resumeAnalyses.id,
  resumeId: resumeAnalyses.resumeId,
  applicationId: resumeAnalyses.applicationId,
  jobDescription: resumeAnalyses.jobDescription,
  resumeFingerprint: resumeAnalyses.resumeFingerprint,
  jobFingerprint: resumeAnalyses.jobFingerprint,
  scoringVersion: resumeAnalyses.scoringVersion,
  promptVersion: resumeAnalyses.promptVersion,
  result: resumeAnalyses.result,
  createdAt: resumeAnalyses.createdAt,
} as const;

function toAnalysisRecord(row: {
  id: string;
  resumeId: string;
  applicationId: string | null;
  jobDescription: string;
  resumeFingerprint: string;
  jobFingerprint: string;
  scoringVersion: string;
  promptVersion: string;
  result: unknown;
  createdAt: Date;
}): AnalysisRecord | null {
  const parsed = analysisSchema.safeParse(row.result);
  if (!parsed.success) return null;

  return {
    id: row.id,
    resumeId: row.resumeId,
    applicationId: row.applicationId,
    jobDescription: row.jobDescription,
    resumeFingerprint: row.resumeFingerprint,
    jobFingerprint: row.jobFingerprint,
    scoringVersion: row.scoringVersion,
    promptVersion: row.promptVersion,
    analysis: parsed.data as TailoringAnalysis,
    createdAt: row.createdAt,
  };
}

/** The reading the page reopens on: the most recent one for this CV. */
export async function getLatestAnalysis(
  scope: Scope,
  resumeId: string,
): Promise<AnalysisRecord | null> {
  const [row] = await db
    .select(ANALYSIS_COLUMNS)
    .from(resumeAnalyses)
    .where(scope.owned(resumeAnalyses.userId, eq(resumeAnalyses.resumeId, resumeId)))
    .orderBy(desc(resumeAnalyses.createdAt))
    .limit(1);

  return row ? toAnalysisRecord(row) : null;
}

export async function getAnalysis(scope: Scope, id: string): Promise<AnalysisRecord | null> {
  const [row] = await db
    .select(ANALYSIS_COLUMNS)
    .from(resumeAnalyses)
    .where(scope.owned(resumeAnalyses.userId, eq(resumeAnalyses.id, id)))
    .limit(1);

  return row ? toAnalysisRecord(row) : null;
}

export async function saveAnalysis(
  scope: Scope,
  input: {
    resumeId: string;
    applicationId: string | null;
    jobDescription: string;
    resumeFingerprint: string;
    jobFingerprint: string;
    scoringVersion: string;
    promptVersion: string;
    analysis: TailoringAnalysis;
    model: string;
  },
): Promise<AnalysisRecord> {
  const [row] = await db
    .insert(resumeAnalyses)
    .values({
      userId: scope.userId,
      resumeId: input.resumeId,
      applicationId: input.applicationId,
      jobDescription: input.jobDescription,
      resumeFingerprint: input.resumeFingerprint,
      jobFingerprint: input.jobFingerprint,
      scoringVersion: input.scoringVersion,
      promptVersion: input.promptVersion,
      result: input.analysis,
      model: input.model,
    })
    .returning(ANALYSIS_COLUMNS);

  return toAnalysisRecord(row!)!;
}

/** Writes back a reading whose figure or suggestion statuses have moved. */
export async function updateAnalysisResult(
  scope: Scope,
  id: string,
  analysis: TailoringAnalysis,
): Promise<boolean> {
  const updated = await db
    .update(resumeAnalyses)
    .set({ result: analysis })
    .where(scope.owned(resumeAnalyses.userId, eq(resumeAnalyses.id, id)))
    .returning({ id: resumeAnalyses.id });

  return updated.length > 0;
}

/**
 * How many readings this account has started in the current calendar month.
 * The cap is applied on the server, where it cannot be argued with.
 */
export async function countAnalysesThisMonth(scope: Scope): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(resumeAnalyses)
    .where(scope.owned(resumeAnalyses.userId, gte(resumeAnalyses.createdAt, monthStart)));

  return row?.total ?? 0;
}

/** How many adverts one CV has been read against, for the delete confirmation. */
export async function countAnalysesFor(scope: Scope, resumeId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(resumeAnalyses)
    .where(scope.owned(resumeAnalyses.userId, eq(resumeAnalyses.resumeId, resumeId)));

  return row?.total ?? 0;
}

/* -------------------------------------------------------------------------- */

export async function listChanges(scope: Scope, resumeId: string): Promise<ResumeChange[]> {
  const rows = await db
    .select({
      id: resumeChanges.id,
      suggestionId: resumeChanges.suggestionId,
      targetId: resumeChanges.targetId,
      target: resumeChanges.target,
      previousValue: resumeChanges.previousValue,
      nextValue: resumeChanges.nextValue,
      createdAt: resumeChanges.createdAt,
    })
    .from(resumeChanges)
    .where(
      scope.owned(
        resumeChanges.userId,
        eq(resumeChanges.resumeId, resumeId),
        isNull(resumeChanges.undoneAt),
      ),
    )
    .orderBy(desc(resumeChanges.createdAt))
    .limit(200);

  return rows.flatMap((row) => {
    const parsed = resumeChangeSchema.safeParse({
      ...row,
      suggestionId: row.suggestionId ?? undefined,
      createdAt: row.createdAt.toISOString(),
    });
    return parsed.success ? [parsed.data as ResumeChange] : [];
  });
}

export async function recordChange(
  scope: Scope,
  input: { resumeId: string; analysisId: string | null; change: ResumeChange },
): Promise<void> {
  await db.insert(resumeChanges).values({
    id: input.change.id,
    userId: scope.userId,
    resumeId: input.resumeId,
    analysisId: input.analysisId,
    suggestionId: input.change.suggestionId ?? null,
    targetId: input.change.targetId,
    target: input.change.target,
    previousValue: input.change.previousValue,
    nextValue: input.change.nextValue,
  });
}

/** Reads one change back, so Undo restores a value the database still holds. */
export async function getChange(scope: Scope, id: string): Promise<ResumeChange | null> {
  const [row] = await db
    .select({
      id: resumeChanges.id,
      suggestionId: resumeChanges.suggestionId,
      targetId: resumeChanges.targetId,
      target: resumeChanges.target,
      previousValue: resumeChanges.previousValue,
      nextValue: resumeChanges.nextValue,
      createdAt: resumeChanges.createdAt,
      resumeId: resumeChanges.resumeId,
    })
    .from(resumeChanges)
    .where(
      scope.owned(resumeChanges.userId, eq(resumeChanges.id, id), isNull(resumeChanges.undoneAt)),
    )
    .limit(1);

  if (!row) return null;

  const parsed = resumeChangeSchema.safeParse({
    ...row,
    suggestionId: row.suggestionId ?? undefined,
    createdAt: row.createdAt.toISOString(),
  });

  return parsed.success ? (parsed.data as ResumeChange) : null;
}

/**
 * Marks a change undone and keeps the row. Returns false when the change is not
 * the caller's, does not exist, or was already undone — so undoing twice cannot
 * restore a value twice.
 */
export async function markChangeUndone(scope: Scope, id: string): Promise<boolean> {
  const marked = await db
    .update(resumeChanges)
    .set({ undoneAt: new Date() })
    .where(
      scope.owned(resumeChanges.userId, eq(resumeChanges.id, id), isNull(resumeChanges.undoneAt)),
    )
    .returning({ id: resumeChanges.id });

  return marked.length > 0;
}

/** The change a change belongs to, used to keep Undo inside one document. */
export async function changeBelongsToResume(
  scope: Scope,
  changeId: string,
  resumeId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: resumeChanges.id })
    .from(resumeChanges)
    .where(
      scope.owned(
        resumeChanges.userId,
        and(
          eq(resumeChanges.id, changeId),
          eq(resumeChanges.resumeId, resumeId),
          isNull(resumeChanges.undoneAt),
        ),
      ),
    )
    .limit(1);

  return Boolean(row);
}

/* -------------------------------------------------------------------------- */

export type ImportRecord = {
  id: string;
  fileName: string;
  pageCount: number;
  extractedText: string;
  result: ResumeImportResult;
  createdAt: Date;
};

function toImportRecord(row: {
  id: string;
  fileName: string;
  pageCount: number;
  extractedText: string;
  result: unknown;
  createdAt: Date;
}): ImportRecord | null {
  const parsed = importResultSchema.safeParse(row.result);
  if (!parsed.success) return null;
  return { ...row, result: parsed.data as ResumeImportResult };
}

export async function createImport(
  scope: Scope,
  input: {
    fileName: string;
    byteSize: number;
    pageCount: number;
    checksum: string;
    fileData: string | null;
    extractedText: string;
    result: ResumeImportResult;
  },
): Promise<ImportRecord> {
  const [row] = await db
    .insert(resumeImports)
    .values({ userId: scope.userId, ...input })
    .returning({
      id: resumeImports.id,
      fileName: resumeImports.fileName,
      pageCount: resumeImports.pageCount,
      extractedText: resumeImports.extractedText,
      result: resumeImports.result,
      createdAt: resumeImports.createdAt,
    });

  return toImportRecord(row!)!;
}

/** The reading a person walked away from mid-review, so the page can reopen it. */
export async function getPendingImport(scope: Scope): Promise<ImportRecord | null> {
  const [row] = await db
    .select({
      id: resumeImports.id,
      fileName: resumeImports.fileName,
      pageCount: resumeImports.pageCount,
      extractedText: resumeImports.extractedText,
      result: resumeImports.result,
      createdAt: resumeImports.createdAt,
    })
    .from(resumeImports)
    .where(scope.owned(resumeImports.userId, eq(resumeImports.status, "review")))
    .orderBy(desc(resumeImports.createdAt))
    .limit(1);

  return row ? toImportRecord(row) : null;
}

export async function getImport(scope: Scope, id: string): Promise<ImportRecord | null> {
  const [row] = await db
    .select({
      id: resumeImports.id,
      fileName: resumeImports.fileName,
      pageCount: resumeImports.pageCount,
      extractedText: resumeImports.extractedText,
      result: resumeImports.result,
      createdAt: resumeImports.createdAt,
    })
    .from(resumeImports)
    .where(scope.owned(resumeImports.userId, eq(resumeImports.id, id)))
    .limit(1);

  return row ? toImportRecord(row) : null;
}

/** Names the document the import became. The file stays as its provenance. */
export async function confirmImport(scope: Scope, id: string, resumeId: string): Promise<boolean> {
  const updated = await db
    .update(resumeImports)
    .set({ status: "confirmed", resumeId })
    .where(scope.owned(resumeImports.userId, eq(resumeImports.id, id)))
    .returning({ id: resumeImports.id });

  return updated.length > 0;
}

export async function deleteImport(scope: Scope, id: string): Promise<boolean> {
  const removed = await db
    .delete(resumeImports)
    .where(scope.owned(resumeImports.userId, eq(resumeImports.id, id)))
    .returning({ id: resumeImports.id });

  return removed.length > 0;
}

/* -------------------------------------------------------------------------- */
/* Provenance and snapshots (ADR-001)                                          */
/* -------------------------------------------------------------------------- */

const provenanceMapSchema = z.record(z.string(), claimRecordSchema);

/** Everything `validateProvenance` can say except what is only a warning about the CV's own words. */
const BLOCKING_EXCEPTIONS = new Set(["contradiction"]);

/** Reads a stored map back, treating one that no longer parses as empty. */
function toProvenance(raw: unknown): ProvenanceMap {
  const parsed = provenanceMapSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

export async function getResumeProvenance(
  scope: Scope,
  resumeId: string,
): Promise<ProvenanceMap | null> {
  const [row] = await db
    .select({ provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, resumeId)))
    .limit(1);

  return row ? toProvenance(row.provenance) : null;
}

export type SaveProvenanceResult =
  { ok: true } | { ok: false; reason: "not_found" | "invalid" | "forged_confirmation" };

/**
 * Stores a provenance map, after bringing it in line with the document.
 *
 * Nothing here can raise a record to `user_confirmed`: a confirmation that is
 * not already stored, exactly as stored, is refused. New confirmations go
 * through `confirmResumeClaim`, which runs on the server with the server's
 * clock. Reconciling first means a confirmation whose text has changed since
 * lapses instead of being saved as if it still held.
 */
export async function saveResumeProvenance(
  scope: Scope,
  resumeId: string,
  incoming: unknown,
): Promise<SaveProvenanceResult> {
  const [row] = await db
    .select({ content: resumes.content, provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, resumeId)))
    .limit(1);
  const content = row ? parseResume(row.content) : null;
  if (!row || !content) return { ok: false, reason: "not_found" };

  const parsed = provenanceMapSchema.safeParse(incoming);
  if (!parsed.success) return { ok: false, reason: "invalid" };

  // Judged as it arrived: reconciling first would quietly lower a forged
  // confirmation and hide that anything was forged.
  if (newConfirmations(toProvenance(row.provenance), parsed.data).length > 0) {
    return { ok: false, reason: "forged_confirmation" };
  }
  const { map } = reconcile(parsed.data, content);
  const blocking = validateProvenance(map, content).filter((i) => !BLOCKING_EXCEPTIONS.has(i.code));
  if (blocking.length > 0) return { ok: false, reason: "invalid" };

  const updated = await db
    .update(resumes)
    .set({ provenance: map })
    .where(scope.owned(resumes.userId, eq(resumes.id, resumeId)))
    .returning({ id: resumes.id });

  return updated.length > 0 ? { ok: true } : { ok: false, reason: "not_found" };
}

/**
 * The person vouches for one item. Reads the document from the database, so the
 * text confirmed is the text stored, and stamps the confirmation with the
 * server's clock.
 */
export async function confirmResumeClaim(
  scope: Scope,
  resumeId: string,
  input: { key: string; origin: ClaimOrigin; source?: SourceRef },
): Promise<
  | { ok: true }
  | { ok: false; reason: "not_found" | "unknown_element" | "empty" | "origin_mismatch" }
> {
  const [row] = await db
    .select({ content: resumes.content, provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, resumeId)))
    .limit(1);
  const content = row ? parseResume(row.content) : null;
  if (!row || !content) return { ok: false, reason: "not_found" };

  const result = confirmClaim(toProvenance(row.provenance), content, { ...input, now: new Date() });
  if (!result.ok) return result;

  await db
    .update(resumes)
    .set({ provenance: result.map })
    .where(scope.owned(resumes.userId, eq(resumes.id, resumeId)));
  return { ok: true };
}

export type RevisionRecord = {
  id: string;
  resumeId: string;
  applicationId: string | null;
  baseRevisionId: string | null;
  kind: RevisionKind;
  content: Resume;
  provenance: ProvenanceMap;
  contentHash: string;
  createdAt: Date;
};

const REVISION_COLUMNS = {
  id: resumeRevisions.id,
  resumeId: resumeRevisions.resumeId,
  applicationId: resumeRevisions.applicationId,
  baseRevisionId: resumeRevisions.baseRevisionId,
  kind: resumeRevisions.kind,
  content: resumeRevisions.content,
  provenance: resumeRevisions.provenance,
  contentHash: resumeRevisions.contentHash,
  createdAt: resumeRevisions.createdAt,
} as const;

function toRevision(row: {
  id: string;
  resumeId: string;
  applicationId: string | null;
  baseRevisionId: string | null;
  kind: string;
  content: unknown;
  provenance: unknown;
  contentHash: string;
  createdAt: Date;
}): RevisionRecord | null {
  const content = parseResume(row.content);
  if (!content || (row.kind !== "master" && row.kind !== "derived")) return null;
  return { ...row, kind: row.kind, content, provenance: toProvenance(row.provenance) };
}

export type CreateRevisionResult =
  | { ok: true; revision: RevisionRecord; created: boolean }
  | {
      ok: false;
      reason:
        | "not_found"
        | "invalid_content"
        | "invalid_provenance"
        | "forged_confirmation"
        | "master_mismatch"
        | "application_not_found"
        | "base_not_found";
    };

/**
 * Freezes a CV as it is now.
 *
 * Everything the caller names is checked against the caller's own rows before
 * anything is written: the document, the application and the base snapshot all
 * have to be theirs. A `master` snapshot must equal the stored Master exactly —
 * a snapshot cannot be used to smuggle different content in under that name —
 * and its provenance cannot carry a confirmation the Master does not. Asking
 * twice for the same content returns the snapshot that already exists.
 *
 * Never touches `resumes.content` or `resumes.original`.
 */
export async function createRevision(
  scope: Scope,
  input: {
    resumeId: string;
    kind: RevisionKind;
    content: unknown;
    provenance?: unknown;
    applicationId?: string | null;
    baseRevisionId?: string | null;
  },
): Promise<CreateRevisionResult> {
  const [source] = await db
    .select({ content: resumes.content, provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, input.resumeId)))
    .limit(1);
  const master = source ? parseResume(source.content) : null;
  if (!source || !master) return { ok: false, reason: "not_found" };

  const content = parseResume(input.content);
  if (!content) return { ok: false, reason: "invalid_content" };

  const hash = createHash("sha256").update(canonicalJson(content)).digest("hex");
  const masterHash = createHash("sha256").update(canonicalJson(master)).digest("hex");
  if (input.kind === "master" && hash !== masterHash) {
    return { ok: false, reason: "master_mismatch" };
  }

  const parsedProvenance = provenanceMapSchema.safeParse(input.provenance ?? {});
  if (!parsedProvenance.success) return { ok: false, reason: "invalid_provenance" };
  if (newConfirmations(toProvenance(source.provenance), parsedProvenance.data).length > 0) {
    return { ok: false, reason: "forged_confirmation" };
  }
  const { map } = reconcile(parsedProvenance.data, content);
  if (validateProvenance(map, content).some((i) => !BLOCKING_EXCEPTIONS.has(i.code))) {
    return { ok: false, reason: "invalid_provenance" };
  }

  const applicationId = input.applicationId ?? null;
  if (applicationId) {
    const [owned] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(scope.owned(applications.userId, eq(applications.id, applicationId)))
      .limit(1);
    if (!owned) return { ok: false, reason: "application_not_found" };
  }

  const baseRevisionId = input.baseRevisionId ?? null;
  if (baseRevisionId) {
    const [base] = await db
      .select({ id: resumeRevisions.id })
      .from(resumeRevisions)
      .where(
        scope.owned(
          resumeRevisions.userId,
          eq(resumeRevisions.id, baseRevisionId),
          eq(resumeRevisions.resumeId, input.resumeId),
        ),
      )
      .limit(1);
    if (!base) return { ok: false, reason: "base_not_found" };
  }

  const [existing] = await db
    .select(REVISION_COLUMNS)
    .from(resumeRevisions)
    .where(
      scope.owned(
        resumeRevisions.userId,
        eq(resumeRevisions.resumeId, input.resumeId),
        eq(resumeRevisions.contentHash, hash),
        eq(resumeRevisions.kind, input.kind),
        applicationId
          ? eq(resumeRevisions.applicationId, applicationId)
          : isNull(resumeRevisions.applicationId),
      ),
    )
    .limit(1);
  const found = existing ? toRevision(existing) : null;
  if (found) return { ok: true, revision: found, created: false };

  const [row] = await db
    .insert(resumeRevisions)
    .values({
      userId: scope.userId,
      resumeId: input.resumeId,
      baseRevisionId,
      applicationId,
      kind: input.kind,
      content,
      provenance: map,
      contentHash: hash,
    })
    .returning(REVISION_COLUMNS);
  const revision = row ? toRevision(row) : null;
  return revision ? { ok: true, revision, created: true } : { ok: false, reason: "not_found" };
}

export async function getRevision(scope: Scope, id: string): Promise<RevisionRecord | null> {
  const [row] = await db
    .select(REVISION_COLUMNS)
    .from(resumeRevisions)
    .where(scope.owned(resumeRevisions.userId, eq(resumeRevisions.id, id)))
    .limit(1);
  return row ? toRevision(row) : null;
}

export async function listRevisions(scope: Scope, resumeId: string): Promise<RevisionRecord[]> {
  const rows = await db
    .select(REVISION_COLUMNS)
    .from(resumeRevisions)
    .where(scope.owned(resumeRevisions.userId, eq(resumeRevisions.resumeId, resumeId)))
    .orderBy(desc(resumeRevisions.createdAt))
    .limit(200);
  return rows.flatMap((row) => {
    const revision = toRevision(row);
    return revision ? [revision] : [];
  });
}

/**
 * Puts a snapshot's content back as the working document — only when the person
 * asks for it, and never before the document as it stands has itself been
 * frozen, so a restore can always be taken back.
 *
 * Provenance is not restored with it. What a person vouched for belongs to the
 * words they vouched for; `saveResumeContent` reconciles, so a confirmation
 * survives only where its text did.
 */
export async function restoreRevision(
  scope: Scope,
  revisionId: string,
): Promise<
  | { ok: true; resumeId: string; content: Resume; safetyRevisionId: string }
  | { ok: false; reason: "not_found" | "snapshot_failed" }
> {
  const revision = await getRevision(scope, revisionId);
  if (!revision) return { ok: false, reason: "not_found" };

  const [current] = await db
    .select({ content: resumes.content, provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, revision.resumeId)))
    .limit(1);
  const currentContent = current ? parseResume(current.content) : null;
  if (!current || !currentContent) return { ok: false, reason: "not_found" };

  const safety = await createRevision(scope, {
    resumeId: revision.resumeId,
    kind: "master",
    content: currentContent,
    provenance: toProvenance(current.provenance),
  });
  if (!safety.ok) return { ok: false, reason: "snapshot_failed" };

  const saved = await saveResumeContent(scope, revision.resumeId, revision.content);
  if (!saved) return { ok: false, reason: "not_found" };

  return {
    ok: true,
    resumeId: revision.resumeId,
    content: revision.content,
    safetyRevisionId: safety.revision.id,
  };
}

/** Every change ever applied to a document, undone ones included, newest first. */
export async function listChangeHistory(
  scope: Scope,
  resumeId: string,
): Promise<Array<ResumeChange & { undoneAt: Date | null }>> {
  const rows = await db
    .select({
      id: resumeChanges.id,
      suggestionId: resumeChanges.suggestionId,
      targetId: resumeChanges.targetId,
      target: resumeChanges.target,
      previousValue: resumeChanges.previousValue,
      nextValue: resumeChanges.nextValue,
      createdAt: resumeChanges.createdAt,
      undoneAt: resumeChanges.undoneAt,
    })
    .from(resumeChanges)
    .where(scope.owned(resumeChanges.userId, eq(resumeChanges.resumeId, resumeId)))
    .orderBy(desc(resumeChanges.createdAt))
    .limit(500);

  return rows.flatMap(({ undoneAt, ...row }) => {
    const parsed = resumeChangeSchema.safeParse({
      ...row,
      suggestionId: row.suggestionId ?? undefined,
      createdAt: row.createdAt.toISOString(),
    });
    return parsed.success ? [{ ...(parsed.data as ResumeChange), undoneAt }] : [];
  });
}

/**
 * Records the CV as it stands as the version used for one application.
 *
 * The snapshot is `derived`, tied to the application, and points at the latest
 * Master snapshot of the same words when there is one, so it is clear what it
 * was cut from. Asking again with nothing changed returns the same snapshot
 * rather than a second copy. Nothing about the working document changes.
 */
export async function attachRevisionToApplication(
  scope: Scope,
  input: { resumeId: string; applicationId: string },
): Promise<CreateRevisionResult> {
  const [row] = await db
    .select({ content: resumes.content, provenance: resumes.provenance })
    .from(resumes)
    .where(scope.owned(resumes.userId, eq(resumes.id, input.resumeId)))
    .limit(1);
  const content = row ? parseResume(row.content) : null;
  if (!row || !content) return { ok: false, reason: "not_found" };

  const hash = createHash("sha256").update(canonicalJson(content)).digest("hex");
  const [base] = await db
    .select({ id: resumeRevisions.id })
    .from(resumeRevisions)
    .where(
      scope.owned(
        resumeRevisions.userId,
        eq(resumeRevisions.resumeId, input.resumeId),
        eq(resumeRevisions.kind, "master"),
        eq(resumeRevisions.contentHash, hash),
      ),
    )
    .orderBy(desc(resumeRevisions.createdAt))
    .limit(1);

  return createRevision(scope, {
    resumeId: input.resumeId,
    kind: "derived",
    content,
    provenance: toProvenance(row.provenance),
    applicationId: input.applicationId,
    baseRevisionId: base?.id ?? null,
  });
}

/** The versions of the CV recorded against one application, newest first. */
export async function listApplicationRevisions(
  scope: Scope,
  applicationId: string,
): Promise<Array<{ id: string; resumeId: string; createdAt: Date; contentHash: string }>> {
  return db
    .select({
      id: resumeRevisions.id,
      resumeId: resumeRevisions.resumeId,
      createdAt: resumeRevisions.createdAt,
      contentHash: resumeRevisions.contentHash,
    })
    .from(resumeRevisions)
    .where(scope.owned(resumeRevisions.userId, eq(resumeRevisions.applicationId, applicationId)))
    .orderBy(desc(resumeRevisions.createdAt))
    .limit(50);
}
