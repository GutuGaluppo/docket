import "server-only";

import { asc, eq, sql } from "drizzle-orm";

import { db } from "@/server/db";
import {
  applications,
  applicationTags,
  resumeAnalyses,
  resumeImports,
  interviewAnswers,
  interviewQuestions,
  interviewSessions,
  resumeChanges,
  resumeRevisions,
  resumes,
  stages,
  statusEvents,
  users,
} from "@/server/db/schema";
import type { Scope } from "./scope";

export type AccountExport = {
  exportedAt: string;
  account: { id: string; name: string | null; email: string; createdAt: string };
  entries: Array<{
    protocolNumber: number;
    company: string;
    website: string | null;
    position: string;
    city: string | null;
    country: string | null;
    notes: string | null;
    stage: string | null;
    tags: string[];
    jobDescription: string | null;
    createdAt: string;
    /** Null unless the application was filed in the rejection archive. */
    rejectedAt: string | null;
    rejectedAtStage: string | null;
    rejectionNote: string | null;
    history: Array<{ stage: string; occurredAt: string; note: string | null }>;
  }>;
  /**
   * The CV, if there is one, and every reading of it. Absent rather than empty
   * on an account that never opened the section — a key that is always there
   * suggests the product holds a CV for everyone, and it does not.
   */
  /**
   * Interview practice: every sitting, its questions, and the person's own
   * answers with how they were marked. The answer key is not included, because
   * it belongs to the question and not to the person.
   */
  practice?: Array<{
    mode: string;
    status: string;
    startedAt: string | null;
    completedAt: string | null;
    questions: Array<{
      position: number;
      prompt: string;
      options: unknown;
      response: unknown;
      evaluation: unknown;
      submittedAt: string | null;
    }>;
  }>;
  cv?: {
    title: string;
    /** The document as it currently reads. */
    content: unknown;
    /** The document as it arrived, before any recommendation was applied. */
    original: unknown;
    updatedAt: string;
    /**
     * Who vouched for what: records keyed by the address of each claim in
     * `content`. A claim without a record was read from a file or typed and has
     * not been confirmed by the person.
     */
    provenance: unknown;
    /** Snapshots of the CV, including the ones recorded against an application. */
    versions: Array<{
      id: string;
      kind: string;
      applicationId: string | null;
      createdAt: string;
      content: unknown;
    }>;
    /** Every change applied, including the ones taken back. */
    changeHistory: Array<{
      targetId: string;
      previousValue: string;
      nextValue: string;
      appliedAt: string;
      undoneAt: string | null;
    }>;
    readings: Array<{
      analyzedAt: string;
      jobDescription: string;
      /** The whole stored reading: requirements, coverage, figure, recommendations. */
      result: unknown;
    }>;
    /**
     * The documents a CV was imported from, named rather than included: the
     * files themselves are megabytes of base64 that the person already has a
     * copy of, and an export nobody can open is worse than one that says what
     * is held and how to ask for it.
     */
    importedFrom: Array<{ fileName: string; pageCount: number; importedAt: string }>;
  };
};

/** Everything the user owns, in one document. GDPR art. 20 / LGPD art. 18. */
export async function exportAccount(scope: Scope): Promise<AccountExport> {
  const [account] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, scope.userId))
    .limit(1);

  if (!account) throw new Error("Account not found");

  const rows = await db
    .select({
      protocolNumber: applications.protocolNumber,
      company: applications.company,
      website: applications.website,
      position: applications.position,
      city: applications.city,
      country: applications.country,
      notes: applications.notes,
      stage: sql<
        string | null
      >`(select s.name from ${stages} s where s.id = ${applications.stageId})`,
      jobDescription: applications.jobDescription,
      createdAt: applications.createdAt,
      rejectedAt: applications.rejectedAt,
      rejectedAtStage: applications.rejectedAtStage,
      rejectionNote: applications.rejectionNote,
      tags: sql<string[]>`coalesce(
        (select array_agg(t.tag order by t.position, t.tag)
           from ${applicationTags} t
          where t.application_id = ${applications}."id"),
        '{}'
      )`,
      history: sql<Array<{ stage: string; occurredAt: string; note: string | null }>>`coalesce(
        (select json_agg(json_build_object(
                  'stage', e.stage_name,
                  'occurredAt', e.occurred_at,
                  'note', e.note
                ) order by e.occurred_at)
           from ${statusEvents} e
          where e.application_id = ${applications}."id"),
        '[]'::json
      )`,
    })
    .from(applications)
    .where(scope.owned(applications.userId))
    .orderBy(asc(applications.protocolNumber));

  const [cv] = await db
    .select({
      title: resumes.title,
      content: resumes.content,
      original: resumes.original,
      provenance: resumes.provenance,
      updatedAt: resumes.updatedAt,
      id: resumes.id,
    })
    .from(resumes)
    .where(scope.owned(resumes.userId))
    .orderBy(asc(resumes.createdAt))
    .limit(1);

  const readings = cv
    ? await db
        .select({
          analyzedAt: resumeAnalyses.createdAt,
          jobDescription: resumeAnalyses.jobDescription,
          result: resumeAnalyses.result,
        })
        .from(resumeAnalyses)
        .where(scope.owned(resumeAnalyses.userId, eq(resumeAnalyses.resumeId, cv.id)))
        .orderBy(asc(resumeAnalyses.createdAt))
    : [];

  const versions = cv
    ? await db
        .select({
          id: resumeRevisions.id,
          kind: resumeRevisions.kind,
          applicationId: resumeRevisions.applicationId,
          createdAt: resumeRevisions.createdAt,
          content: resumeRevisions.content,
        })
        .from(resumeRevisions)
        .where(scope.owned(resumeRevisions.userId, eq(resumeRevisions.resumeId, cv.id)))
        .orderBy(asc(resumeRevisions.createdAt))
    : [];

  const changes = cv
    ? await db
        .select({
          targetId: resumeChanges.targetId,
          previousValue: resumeChanges.previousValue,
          nextValue: resumeChanges.nextValue,
          appliedAt: resumeChanges.createdAt,
          undoneAt: resumeChanges.undoneAt,
        })
        .from(resumeChanges)
        .where(scope.owned(resumeChanges.userId, eq(resumeChanges.resumeId, cv.id)))
        .orderBy(asc(resumeChanges.createdAt))
    : [];

  const imports = cv
    ? await db
        .select({
          fileName: resumeImports.fileName,
          pageCount: resumeImports.pageCount,
          importedAt: resumeImports.createdAt,
        })
        .from(resumeImports)
        .where(scope.owned(resumeImports.userId))
        .orderBy(asc(resumeImports.createdAt))
    : [];

  const sessions = await db
    .select({
      id: interviewSessions.id,
      mode: interviewSessions.mode,
      status: interviewSessions.status,
      startedAt: interviewSessions.startedAt,
      completedAt: interviewSessions.completedAt,
    })
    .from(interviewSessions)
    .where(scope.owned(interviewSessions.userId))
    .orderBy(asc(interviewSessions.createdAt));

  const practiceRows = sessions.length
    ? await db
        .select({
          sessionId: interviewQuestions.sessionId,
          position: interviewQuestions.position,
          prompt: interviewQuestions.prompt,
          options: interviewQuestions.options,
          response: interviewAnswers.response,
          evaluation: interviewAnswers.evaluation,
          submittedAt: interviewAnswers.submittedAt,
        })
        .from(interviewQuestions)
        .leftJoin(interviewAnswers, eq(interviewAnswers.questionId, interviewQuestions.id))
        .where(scope.owned(interviewQuestions.userId))
        .orderBy(asc(interviewQuestions.sessionId), asc(interviewQuestions.position))
    : [];

  const practice = sessions.map((session) => ({
    mode: session.mode,
    status: session.status,
    startedAt: session.startedAt?.toISOString() ?? null,
    completedAt: session.completedAt?.toISOString() ?? null,
    questions: practiceRows
      .filter((row) => row.sessionId === session.id)
      .map((row) => ({
        position: row.position,
        prompt: row.prompt,
        options: row.options,
        response: row.response ?? null,
        evaluation: row.evaluation ?? null,
        submittedAt: row.submittedAt?.toISOString() ?? null,
      })),
  }));

  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: account.id,
      name: account.name,
      email: account.email,
      createdAt: account.createdAt.toISOString(),
    },
    entries: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      rejectedAt: row.rejectedAt?.toISOString() ?? null,
      history: row.history ?? [],
      tags: row.tags ?? [],
    })),
    ...(practice.length > 0 ? { practice } : {}),
    ...(cv
      ? {
          cv: {
            title: cv.title,
            content: cv.content,
            original: cv.original,
            updatedAt: cv.updatedAt.toISOString(),
            provenance: cv.provenance,
            versions: versions.map((version) => ({
              ...version,
              createdAt: version.createdAt.toISOString(),
            })),
            changeHistory: changes.map((change) => ({
              ...change,
              appliedAt: change.appliedAt.toISOString(),
              undoneAt: change.undoneAt?.toISOString() ?? null,
            })),
            readings: readings.map((reading) => ({
              analyzedAt: reading.analyzedAt.toISOString(),
              jobDescription: reading.jobDescription,
              result: reading.result,
            })),
            importedFrom: imports.map((item) => ({
              fileName: item.fileName,
              pageCount: item.pageCount,
              importedAt: item.importedAt.toISOString(),
            })),
          },
        }
      : {}),
  };
}

/**
 * Hard delete. Sessions, accounts, applications, tags, status events, the CV,
 * its readings and its change history all cascade from `users`, so removing the
 * row removes the person entirely.
 */
export async function deleteAccount(scope: Scope): Promise<void> {
  await db.delete(users).where(eq(users.id, scope.userId));
}
