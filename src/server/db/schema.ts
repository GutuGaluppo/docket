import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import type { AdapterAccountType } from "next-auth/adapters";

/* ---------------------------------------------------------------------------
   Auth.js — shape required by @auth/drizzle-adapter.
--------------------------------------------------------------------------- */

export const users = pgTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: timestamp("email_verified", { mode: "date", withTimezone: true }),
  image: text("image"),
  /**
   * Secret path segment for the calendar feed. Apple Calendar and Google
   * Calendar fetch a subscription URL unauthenticated, so the URL itself is
   * the credential. Null until the user first asks for the feed.
   */
  calendarToken: text("calendar_token").unique(),
  /**
   * Days of silence before a follow-up nudge. Null means off, which is the
   * default: nobody is opted into email they did not ask for.
   */
  followUpDays: integer("follow_up_days"),
  /**
   * Which CV the editor opens on. A pointer rather than a flag on the rows
   * themselves: two rows can both be marked active and only one of them can be
   * true, whereas a column here cannot disagree with itself. It goes null when
   * the CV it names is deleted, which is exactly the behaviour the editor wants
   * — an empty state rather than a silent switch to somebody else's document.
   */
  activeResumeId: text("active_resume_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable(
  "accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/**
 * One row per nudge actually sent. This is what makes the cron idempotent — it
 * can run twice in a minute, or be retried after a crash, without emailing
 * anyone twice — and it is also the "only once per application" rule: a weekly
 * reminder about the same dead application is nagging, not a service.
 */
export const reminders = pgTable(
  "reminders",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reminders_application_idx").on(t.applicationId)],
);

/* ---------------------------------------------------------------------------
   Billing — filled in during phase 4. `plan` and `periodEnd` live here so the
   render path never has to call the payment provider's API.
--------------------------------------------------------------------------- */

export const planEnum = pgEnum("plan", ["free", "pro", "teams"]);

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "canceled",
  "incomplete",
]);

export const subscriptions = pgTable("subscriptions", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  customerId: text("customer_id"),
  subscriptionId: text("subscription_id"),
  plan: planEnum("plan").notNull().default("free"),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Webhook idempotency: the provider's event id is the primary key. */
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------------------------------------------------------------------
   The docket itself.
--------------------------------------------------------------------------- */

/**
 * A column on the board. Every user owns their own ordered set, seeded with a
 * default funnel on first use and editable from there.
 *
 * `kind` is not decoration: the board needs to know where an entry starts and
 * which columns end the process, and that must survive the user renaming
 * "Offer received" to whatever they like.
 */
export const stageKindEnum = pgEnum("stage_kind", ["start", "middle", "won", "lost"]);

export const stages = pgTable(
  "stages",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Sparse ordering, so a column can be inserted between two others. */
    position: integer("position").notNull(),
    kind: stageKindEnum("kind").notNull().default("middle"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stages_user_position_idx").on(t.userId, t.position)],
);

export const applications = pgTable(
  "applications",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Per-user sequential protocol number. Nº 001 belongs to each docket. */
    protocolNumber: integer("protocol_number").notNull(),
    company: text("company").notNull(),
    website: text("website"),
    position: text("position").notNull(),
    city: text("city"),
    country: text("country"),
    notes: text("notes"),
    /** Cache of the latest status_events row; status_events stays the history. */
    stageId: text("stage_id").references(() => stages.id, { onDelete: "set null" }),
    /** The pasted job ad. Kept so the detector can be re-run as the dictionary grows. */
    jobDescription: text("job_description"),
    /**
     * IANA zone captured from the browser when the entry was stamped. The
     * stamp must keep showing the local time of the moment it was created,
     * even when the person reads it later from another country.
     */
    timezone: text("timezone"),
    /**
     * When the refusal was filed. Null is the register's ordinary state — an
     * application still waiting on an answer — and every listing that means
     * "still in play" reads this one column.
     *
     * A rejection is filed, never deleted: the entry keeps its number, its
     * stamp and its history, and only stops appearing where open applications
     * are counted.
     */
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    /**
     * The column the process had reached when the refusal came, copied by name
     * for the reason status_events copies it: the archive has to keep reading
     * correctly after that column is renamed or removed. It is what separates
     * "they never replied" from "they said no after three interviews".
     */
    rejectedAtStage: text("rejected_at_stage"),
    /** What the refusal said, when it said anything. Cleared if the entry reopens. */
    rejectionNote: text("rejection_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("applications_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("applications_user_company_idx").on(t.userId, t.company),
    uniqueIndex("applications_user_protocol_idx").on(t.userId, t.protocolNumber),
    index("applications_stage_idx").on(t.stageId),
    index("applications_user_rejected_idx").on(t.userId, t.rejectedAt.desc()),
  ],
);

export const applicationTags = pgTable(
  "application_tags",
  {
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    /** Preserves the order the detector found them in. */
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.applicationId, t.tag] }),
    index("application_tags_tag_idx").on(t.tag),
  ],
);

/**
 * What the advert said the job offers, one row per benefit.
 *
 * Shaped like `application_tags` and for the same reasons: the order the
 * detector found them in is worth keeping, and a benefit indexed on its own is
 * what makes "how many of these offer a pension" answerable later without a
 * scan of every description.
 *
 * Held apart from the tags rather than folded in beside them. A stack tag and a
 * benefit are read off the same text but answer different questions — what the
 * job needs against what it gives — and a single list would make the register
 * unable to tell them apart.
 */
export const applicationBenefits = pgTable(
  "application_benefits",
  {
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    benefit: text("benefit").notNull(),
    /** Preserves the order the detector found them in. */
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.applicationId, t.benefit] }),
    index("application_benefits_benefit_idx").on(t.benefit),
  ],
);

/** Append-only. Never update or delete a row here. */
export const statusEvents = pgTable(
  "status_events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    stageId: text("stage_id").references(() => stages.id, { onDelete: "set null" }),
    /** Kept alongside the reference so history survives a column being deleted. */
    stageName: text("stage_name").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
  },
  (t) => [index("status_events_application_idx").on(t.applicationId, t.occurredAt)],
);

/**
 * A scheduled interview. Reached only through its application, which is what
 * ties it to an owner — there is no userId here on purpose, so a row cannot
 * disagree with its parent about who it belongs to.
 */
export const interviews = pgTable(
  "interviews",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** Minutes. The calendar needs a duration to emit a real DTEND. */
    durationMinutes: integer("duration_minutes").notNull().default(60),
    location: text("location"),
    notes: text("notes"),
    /**
     * IANA zone the interview was scheduled in. Without it the month grid has
     * to guess, and a 09:00 in Auckland lands on the wrong day in UTC.
     */
    timezone: text("timezone"),
    /** Minutes before the start for the VALARM the calendar clients fire. */
    remindMinutes: integer("remind_minutes").notNull().default(60),
    /** Stable across edits so subscribed calendars update instead of duplicating. */
    uid: text("uid")
      .notNull()
      .$defaultFn(() => `${crypto.randomUUID()}@docket.app`),
    /** Bumped on every edit; calendar clients use it to pick the newer copy. */
    sequence: integer("sequence").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("interviews_application_starts_idx").on(t.applicationId, t.startsAt)],
);

/* ---------------------------------------------------------------------------
   CV tailoring. One CV per account for now, read against one advert at a time.
--------------------------------------------------------------------------- */

/**
 * The working document, and the one it started as.
 *
 * `content` is the structured CV the editor writes to; `original` is whatever
 * was first imported or typed and is never written again. Section 33 of the
 * brief asks that no change silently destroys the CV a person arrived with, and
 * a second column is the cheapest form that promise can take — every applied
 * change is reversible one at a time through `resume_changes`, and the whole
 * document is recoverable in one step through this one.
 *
 * Stored as JSON rather than as a dozen tables because nothing queries inside
 * it: the CV is read whole, written whole, and addressed by the ids the
 * document itself carries.
 */
export const resumes = pgTable(
  "resumes",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("My CV"),
    /** How this document got here: an imported PDF, typed in, or a copy. */
    source: text("source").notNull().default("manual"),
    /** The name of the file it was read from, when it was read from one. */
    originalFileName: text("original_file_name"),
    /** When it was last read against an advert. Null until it has been. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    content: jsonb("content").notNull(),
    original: jsonb("original").notNull(),
    /**
     * Who vouched for what: the `ProvenanceMap` of `lib/resume/provenance`,
     * keyed by the addresses the document already carries. Beside the content
     * rather than inside it, because `resumeSchema` drops fields it does not
     * know. Empty for every document saved before this existed, which reads as
     * "extracted, never confirmed".
     */
    provenance: jsonb("provenance").notNull().default({}),
    /**
     * Set on a working copy: the document it was copied from, which is the only
     * one it can be promoted into. Null for every document that is not a copy,
     * and set null again if the original is deleted — the copy is then just a CV.
     */
    parentResumeId: text("parent_resume_id").references((): AnyPgColumn => resumes.id, {
      onDelete: "set null",
    }),
    /**
     * SHA-256 of the parent's content when the copy was made. Promotion compares
     * it with the parent as it is now, so a Master edited in the meantime is
     * never overwritten by a copy that did not know about the edit.
     */
    baseContentHash: text("base_content_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("resumes_user_updated_idx").on(t.userId, t.updatedAt.desc()),
    index("resumes_parent_idx").on(t.userId, t.parentResumeId),
  ],
);

/**
 * One reading of one CV against one advert.
 *
 * The advert is copied in rather than referenced, because the entry it came
 * from can be corrected or deleted and a stored reading has to keep meaning
 * what it meant. `applicationId` stays as the link when there is one, and goes
 * null rather than taking the reading down with it.
 *
 * `result` holds the whole structured reading — the job analysis, the coverage,
 * the figure and the recommendations with their current status — so reopening
 * the page restores exactly the panel the person left.
 */
export const resumeAnalyses = pgTable(
  "resume_analyses",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    applicationId: text("application_id").references(() => applications.id, {
      onDelete: "set null",
    }),
    jobDescription: text("job_description").notNull(),
    /**
     * Fingerprints of the two documents as they were when this ran.
     *
     * A figure belongs to one CV read against one advert, and both can change
     * underneath it. Comparing hashes is what lets the interface say "this
     * describes what you are looking at" or "this is stale" without guessing
     * from timestamps — and what stops a reading of one CV from ever being
     * shown beside another.
     */
    resumeFingerprint: text("resume_fingerprint").notNull().default(""),
    jobFingerprint: text("job_fingerprint").notNull().default(""),
    /**
     * Which algorithm and which instructions produced it.
     *
     * A figure computed by an older scorer is not a stale reading of the same
     * documents — it is an answer to a different question, and comparing the
     * two would be comparing things that were never comparable. Both are part
     * of whether a stored reading is current.
     */
    scoringVersion: text("scoring_version").notNull().default("1"),
    promptVersion: text("prompt_version").notNull().default("1"),
    result: jsonb("result").notNull(),
    /** Which reading produced it: the model's name, or "heuristic". */
    model: text("model").notNull().default("heuristic"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("resume_analyses_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("resume_analyses_resume_idx").on(t.resumeId),
  ],
);

/**
 * One PDF, read in.
 *
 * The file itself is kept, base64 in a column, and the reasons are the ones
 * section 22 of the brief gives: a parse that went wrong can be re-run against
 * the original, an import can be repeated, and a person can be shown what their
 * CV was read from. It lives in Postgres because that is where everything else
 * in this product lives — there is no object store to put it in, and adding one
 * to hold a document under four megabytes would be infrastructure bought for a
 * single feature.
 *
 * It is private by construction: nothing serves this column, no route returns
 * it, and every query that reaches the table filters by owner.
 *
 * `result` holds the interpretation awaiting review. Once the person confirms
 * it, `resumeId` names the document it became and the structured CV is the
 * source of truth from then on — the file is only where it came from.
 */
export const resumeImports = pgTable(
  "resume_imports",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null until the review is confirmed. */
    /**
     * Null until the review is confirmed, and cascading afterwards: the file is
     * the provenance of one document, so deleting that document has to take the
     * file with it. Section 47 — what the interface calls permanent deletion
     * has to be permanent deletion.
     */
    resumeId: text("resume_id").references(() => resumes.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    byteSize: integer("byte_size").notNull(),
    pageCount: integer("page_count").notNull().default(0),
    /** SHA-256 of the file, so the same CV uploaded twice is recognisable. */
    checksum: text("checksum").notNull(),
    /** The original document, base64. Never served, never logged. */
    fileData: text("file_data"),
    /** What came out of the PDF, kept for re-parsing without the file. */
    extractedText: text("extracted_text").notNull().default(""),
    result: jsonb("result").notNull(),
    status: text("status").notNull().default("review"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("resume_imports_user_created_idx").on(t.userId, t.createdAt.desc())],
);

/**
 * Append-only history of applied changes. Undo reads the previous value from
 * here and marks the row undone rather than deleting it.
 */
export const resumeChanges = pgTable(
  "resume_changes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    analysisId: text("analysis_id").references(() => resumeAnalyses.id, { onDelete: "set null" }),
    suggestionId: text("suggestion_id"),
    /** The flattened address, kept for display; `target` is what Undo writes through. */
    targetId: text("target_id").notNull(),
    target: jsonb("target").notNull(),
    previousValue: text("previous_value").notNull(),
    nextValue: text("next_value").notNull(),
    /**
     * Set when the change is undone. The row stays: the history of what was
     * applied and taken back is part of what a person can see, and a history
     * that deletes itself when you use Undo is not one.
     */
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("resume_changes_resume_created_idx").on(t.resumeId, t.createdAt.desc())],
);

/**
 * A frozen copy of a CV, as it was at one moment.
 *
 * Never updated: a trigger in migration 0008 refuses any UPDATE, so a snapshot
 * a document was sent from cannot drift afterwards. Deletes are allowed so that
 * removing a CV or an account takes its snapshots with it — permanent deletion
 * has to be permanent.
 *
 * `baseRevisionId` has no foreign key on purpose. Any referential action on it
 * would either delete history or rewrite a row the trigger forbids rewriting;
 * a pointer at a snapshot that cascaded away reads as "base unknown".
 * `applicationId` goes null rather than taking the snapshot with it.
 *
 * `content` is a whole CV: it is never logged and never leaves the owner.
 */
export const resumeRevisions = pgTable(
  "resume_revisions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    baseRevisionId: text("base_revision_id"),
    applicationId: text("application_id").references(() => applications.id, {
      onDelete: "set null",
    }),
    /** `master` is the document itself; `derived` was made for something else. */
    kind: text("kind").notNull(),
    content: jsonb("content").notNull(),
    provenance: jsonb("provenance").notNull().default({}),
    /** SHA-256 of the canonical content, computed on the server. */
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("resume_revisions_resume_created_idx").on(t.userId, t.resumeId, t.createdAt.desc()),
    index("resume_revisions_hash_idx").on(t.userId, t.contentHash),
  ],
);

/**
 * What each account has asked of the model, counted where it cannot be argued
 * with.
 *
 * `ai_usage_counters` is the gate: one row per account, month and operation,
 * raised by a single statement that refuses to pass the limit, so two requests
 * arriving together cannot both take the last place. `ai_usage_ledger` is the
 * record: one row per reservation, keyed by an idempotency key so a retry is not
 * a second charge, with no document, advert or answer in it.
 *
 * The counter can only err upwards (a crash between its two steps leaves it one
 * too high, never one too low); reconciling it from the ledger is P5.1.
 */
export const aiUsageCounters = pgTable(
  "ai_usage_counters",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** UTC month, `2026-10`. */
    period: text("period").notNull(),
    operation: text("operation").notNull(),
    used: integer("used").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.period, t.operation] })],
);

export const aiUsageLedger = pgTable(
  "ai_usage_ledger",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    operation: text("operation").notNull(),
    period: text("period").notNull(),
    /** Unique across the table; minted on the server, never taken from a client. */
    idempotencyKey: text("idempotency_key").notNull(),
    /** `reserved` | `committed` | `refunded`. */
    status: text("status").notNull().default("reserved"),
    model: text("model"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    /** Estimated cost in micro-dollars (1 USD = 1,000,000). */
    microUsd: integer("micro_usd"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("ai_usage_ledger_idempotency_idx").on(t.idempotencyKey),
    index("ai_usage_ledger_user_period_idx").on(t.userId, t.period),
  ],
);

/**
 * Interview practice (P4.2).
 *
 * A plan belongs to one application and is tied to the fingerprints of the CV
 * and the advert it was made from, so it can say when it has gone stale instead
 * of quietly describing documents that changed. A session is one sitting; its
 * questions carry the answer key, which is read only by the server and never
 * sent to a browser. An answer is the person's own words and is private: it
 * never edits the CV, and it goes with the account when the account goes.
 */
export const interviewPlans = pgTable(
  "interview_plans",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    resumeFingerprint: text("resume_fingerprint").notNull(),
    jobFingerprint: text("job_fingerprint").notNull(),
    /** `active` | `stale` | `archived`. */
    status: text("status").notNull().default("active"),
    /** Requirement ids and the action chosen for each. No CV text, no advert text. */
    content: jsonb("content").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("interview_plans_user_app_idx").on(t.userId, t.applicationId, t.createdAt.desc())],
);

export const interviewSessions = pgTable(
  "interview_sessions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    planId: text("plan_id")
      .notNull()
      .references(() => interviewPlans.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** `quiz` | `mock`. */
    mode: text("mode").notNull(),
    /** `not_started` | `in_progress` | `completed` | `expired`. */
    status: text("status").notNull().default("not_started"),
    /** A retry of the same request returns this session instead of making another. */
    idempotencyKey: text("idempotency_key").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("interview_sessions_idem_idx").on(t.userId, t.idempotencyKey),
    index("interview_sessions_plan_idx").on(t.planId),
  ],
);

export const interviewQuestions = pgTable(
  "interview_questions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sessionId: text("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** `single_select` | `multi_select` | `true_false` | `open`. */
    kind: text("kind").notNull(),
    requirementRef: text("requirement_ref"),
    prompt: text("prompt").notNull(),
    /** What the browser may see: option ids and labels only. */
    options: jsonb("options"),
    /** Server only. Never selected by a query that feeds the browser. */
    answerKey: jsonb("answer_key"),
    /** Server only until the question is answered. */
    explanation: text("explanation"),
    rubric: jsonb("rubric"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("interview_questions_pos_idx").on(t.sessionId, t.position)],
);

export const interviewAnswers = pgTable(
  "interview_answers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    questionId: text("question_id")
      .notNull()
      .references(() => interviewQuestions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The person's own response: option ids, or their own words. Private. */
    response: jsonb("response").notNull(),
    evaluation: jsonb("evaluation"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // One answer per question: a second submit finds the first instead of adding to it.
  (t) => [uniqueIndex("interview_answers_question_idx").on(t.questionId)],
);

/* --------------------------------------------------------------------------- */

export const usersRelations = relations(users, ({ many, one }) => ({
  applications: many(applications),
  resumes: many(resumes),
  subscription: one(subscriptions, {
    fields: [users.id],
    references: [subscriptions.userId],
  }),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
  user: one(users, { fields: [applications.userId], references: [users.id] }),
  stage: one(stages, { fields: [applications.stageId], references: [stages.id] }),
  tags: many(applicationTags),
  benefits: many(applicationBenefits),
  events: many(statusEvents),
  interviews: many(interviews),
}));

export const stagesRelations = relations(stages, ({ one, many }) => ({
  user: one(users, { fields: [stages.userId], references: [users.id] }),
  applications: many(applications),
}));

export const interviewsRelations = relations(interviews, ({ one }) => ({
  application: one(applications, {
    fields: [interviews.applicationId],
    references: [applications.id],
  }),
}));

export const applicationTagsRelations = relations(applicationTags, ({ one }) => ({
  application: one(applications, {
    fields: [applicationTags.applicationId],
    references: [applications.id],
  }),
}));

export const applicationBenefitsRelations = relations(applicationBenefits, ({ one }) => ({
  application: one(applications, {
    fields: [applicationBenefits.applicationId],
    references: [applications.id],
  }),
}));

export const statusEventsRelations = relations(statusEvents, ({ one }) => ({
  application: one(applications, {
    fields: [statusEvents.applicationId],
    references: [applications.id],
  }),
}));

export const resumesRelations = relations(resumes, ({ one, many }) => ({
  user: one(users, { fields: [resumes.userId], references: [users.id] }),
  analyses: many(resumeAnalyses),
  changes: many(resumeChanges),
}));

export const resumeAnalysesRelations = relations(resumeAnalyses, ({ one }) => ({
  resume: one(resumes, { fields: [resumeAnalyses.resumeId], references: [resumes.id] }),
  application: one(applications, {
    fields: [resumeAnalyses.applicationId],
    references: [applications.id],
  }),
}));

export const resumeChangesRelations = relations(resumeChanges, ({ one }) => ({
  resume: one(resumes, { fields: [resumeChanges.resumeId], references: [resumes.id] }),
}));

export const schema = {
  users,
  accounts,
  sessions,
  verificationTokens,
  subscriptions,
  webhookEvents,
  applications,
  applicationTags,
  applicationBenefits,
  statusEvents,
  stages,
  interviews,
  reminders,
  resumes,
  resumeAnalyses,
  resumeChanges,
  resumeImports,
  usersRelations,
  resumesRelations,
  resumeAnalysesRelations,
  resumeChangesRelations,
  stagesRelations,
  interviewsRelations,
  applicationsRelations,
  applicationTagsRelations,
  applicationBenefitsRelations,
  statusEventsRelations,
};

export type Application = typeof applications.$inferSelect;
export type NewApplication = typeof applications.$inferInsert;
export type Stage = typeof stages.$inferSelect;
export type StageKind = (typeof stageKindEnum.enumValues)[number];
export type Interview = typeof interviews.$inferSelect;
export type ResumeRow = typeof resumes.$inferSelect;
export type ResumeAnalysisRow = typeof resumeAnalyses.$inferSelect;
export type ResumeChangeRow = typeof resumeChanges.$inferSelect;
export type ResumeImportRow = typeof resumeImports.$inferSelect;
