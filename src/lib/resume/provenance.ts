import { z } from "zod";

import type { Resume, ResumeSectionId } from "./schema";
import { resumeElements } from "./target";

/**
 * Where each fact in the CV came from, and whether the person has vouched for it.
 *
 * The provenance lives beside the document, keyed by the same addresses the
 * suggestions use (`targetKey`), rather than inside it: `resumeSchema` drops
 * what it does not know, so a field added to the document would be lost the
 * first time an old reader parsed and re-saved it. Where the map is stored is
 * decided with the migration (ADR-001, P1.3); everything here is pure.
 *
 * Three rules shape the module:
 *
 * - A fact is only `user_confirmed` through `confirmClaim`, which is a person's
 *   act. Nothing derived — an import, a suggestion, a quiz — can produce it.
 * - A confirmation belongs to the text that was confirmed. Edit the text and
 *   the confirmation lapses (`reconcile`), because the person vouched for the
 *   old words.
 * - Absence of a record is not absence of a fact. A document saved before this
 *   existed has no records, and its items read as `source_extracted`: present,
 *   but never promoted on the person's behalf.
 */

export const EVIDENCE_STATES = [
  "user_confirmed",
  "source_extracted",
  "uncertain",
  "not_evidenced",
] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export const CLAIM_ORIGINS = [
  "professional_experience",
  "personal_project",
  "education",
  "skills_declaration",
  "certification",
] as const;
export type ClaimOrigin = (typeof CLAIM_ORIGINS)[number];

/**
 * A pointer into something the person already owns, never a URL. There is no
 * variant that carries one, so a stored reference cannot be turned into a
 * request to an address somebody else chose.
 */
export const sourceRefSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("import"),
    importId: z.string().min(1).max(64),
    page: z.number().int().min(1).max(100).optional(),
  }),
  z.object({ kind: z.literal("typed") }),
]);
export type SourceRef = z.output<typeof sourceRefSchema>;

export const claimRecordSchema = z.object({
  key: z.string().min(1).max(200),
  origin: z.enum(CLAIM_ORIGINS),
  state: z.enum(EVIDENCE_STATES),
  source: sourceRefSchema.optional(),
  /** ISO timestamp of the person's confirmation. Present exactly when confirmed. */
  confirmedAt: z.string().datetime().optional(),
  /** Fingerprint of the text that was confirmed. Present exactly when confirmed. */
  confirmedFingerprint: z.string().min(1).max(32).optional(),
});
export type ClaimRecord = z.output<typeof claimRecordSchema>;

export type ProvenanceMap = Readonly<Record<string, ClaimRecord>>;

/** Which origins a section can legitimately hold. */
const SECTION_ORIGINS: Partial<Record<ResumeSectionId, readonly ClaimOrigin[]>> = {
  experience: ["professional_experience"],
  projects: ["personal_project"],
  education: ["education"],
  skills: ["skills_declaration"],
  certifications: ["certification"],
};

/**
 * Change detection, not security: two 32-bit FNV-1a passes over the text, so a
 * different string almost never reads as the same one. Synchronous because the
 * callers are pure and run on both the server and the client.
 */
export function textFingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

/** The state of an item, reading a missing record as extracted rather than confirmed. */
export function stateOf(map: ProvenanceMap, key: string): EvidenceState {
  return map[key]?.state ?? "source_extracted";
}

/** The only state that may be written as the person's own history. */
export function isUsableAsFact(state: EvidenceState): boolean {
  return state === "user_confirmed";
}

function sectionOf(key: string): ResumeSectionId | null {
  const head = key.split("/")[0];
  return head && head in SECTION_ORIGINS ? (head as ResumeSectionId) : null;
}

/** What an import found. Never confirmed, whatever the caller asks for. */
export function recordExtracted(
  map: ProvenanceMap,
  input: { key: string; origin: ClaimOrigin; source: SourceRef },
): ProvenanceMap {
  const existing = map[input.key];
  // A confirmation is the person's; a later import must not overwrite it.
  if (existing?.state === "user_confirmed") return map;
  return {
    ...map,
    [input.key]: claimRecordSchema.parse({
      key: input.key,
      origin: input.origin,
      state: "source_extracted",
      source: input.source,
    }),
  };
}

export type ConfirmResult =
  | { ok: true; map: ProvenanceMap }
  | { ok: false; reason: "unknown_element" | "empty" | "origin_mismatch" };

/**
 * The person vouches for one item. Refused when the address does not exist, when
 * there is no text to vouch for, or when the origin does not fit the section —
 * a bullet under Experience cannot be declared a certification.
 */
export function confirmClaim(
  map: ProvenanceMap,
  resume: Resume,
  input: { key: string; origin: ClaimOrigin; source?: SourceRef; now: Date },
): ConfirmResult {
  const element = resumeElements(resume).find((e) => e.key === input.key);
  if (!element) return { ok: false, reason: "unknown_element" };
  if (!element.text.trim()) return { ok: false, reason: "empty" };

  const allowed = SECTION_ORIGINS[element.target.sectionId];
  if (allowed && !allowed.includes(input.origin)) return { ok: false, reason: "origin_mismatch" };

  const previous = map[input.key];
  return {
    ok: true,
    map: {
      ...map,
      [input.key]: claimRecordSchema.parse({
        key: input.key,
        origin: input.origin,
        state: "user_confirmed",
        // A claim with no import behind it was typed by the person; a record never
        // loses its source, so lowering it later cannot leave it unexplained.
        source: input.source ?? previous?.source ?? { kind: "typed" },
        confirmedAt: input.now.toISOString(),
        confirmedFingerprint: textFingerprint(element.text),
      }),
    },
  };
}

/** The same record with the confirmation and its proof taken off. */
function unconfirmed(record: ClaimRecord): ClaimRecord {
  return claimRecordSchema.parse({
    key: record.key,
    origin: record.origin,
    state: "source_extracted",
    source: record.source ?? { kind: "typed" },
  });
}

/** The person withdraws a confirmation. The record stays, as extracted. */
export function withdrawConfirmation(map: ProvenanceMap, key: string): ProvenanceMap {
  const record = map[key];
  if (!record || record.state !== "user_confirmed") return map;
  return { ...map, [key]: unconfirmed(record) };
}

export type ReconcileResult = {
  map: ProvenanceMap;
  /** Keys whose confirmation lapsed because the text changed. */
  lapsed: string[];
  /** Keys dropped because the element no longer exists. */
  removed: string[];
};

/**
 * Brings the map back in line with the document after it was edited.
 *
 * A confirmed item whose text no longer matches what was confirmed drops to
 * `source_extracted`; a record for an element that is gone is removed. Neither
 * outcome ever raises a state, so reconciling can only make the map more
 * cautious.
 */
export function reconcile(map: ProvenanceMap, resume: Resume): ReconcileResult {
  const texts = new Map(resumeElements(resume).map((e) => [e.key, e.text]));
  const next: Record<string, ClaimRecord> = {};
  const lapsed: string[] = [];
  const removed: string[] = [];

  for (const [key, record] of Object.entries(map)) {
    const text = texts.get(key);
    if (text === undefined) {
      removed.push(key);
      continue;
    }
    if (
      record.state === "user_confirmed" &&
      record.confirmedFingerprint !== textFingerprint(text)
    ) {
      next[key] = unconfirmed(record);
      lapsed.push(key);
      continue;
    }
    next[key] = record;
  }
  return { map: next, lapsed, removed };
}

export type ProvenanceIssueCode =
  | "invalid_record"
  | "key_mismatch"
  | "unknown_element"
  | "origin_mismatch"
  | "confirmed_without_proof"
  | "proof_without_confirmation"
  | "extracted_without_source"
  | "stale_confirmation"
  | "contradiction";

export type ProvenanceIssue = { code: ProvenanceIssueCode; key: string };

/** Years in a free-text date, as numbers. "Jan 2019" → 2019; "" → null. */
function yearOf(date: string): number | null {
  const match = date.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

/**
 * Checks a stored map against the document. Reports, never repairs: the caller
 * decides whether an issue blocks a save or only warns.
 *
 * Contradictions are facts that cannot both be true inside one entry — a role
 * marked current that also has an end date, or one that ends before it starts.
 * The check is on the CV's own words and says nothing about the world.
 */
export function validateProvenance(input: unknown, resume: Resume): ProvenanceIssue[] {
  const issues: ProvenanceIssue[] = [];
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return [{ code: "invalid_record", key: "" }];
  }

  const elements = new Map(resumeElements(resume).map((e) => [e.key, e]));

  for (const [key, raw] of Object.entries(input)) {
    const parsed = claimRecordSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push({ code: "invalid_record", key });
      continue;
    }
    const record = parsed.data;
    if (record.key !== key) issues.push({ code: "key_mismatch", key });

    const element = elements.get(key);
    if (!element) {
      issues.push({ code: "unknown_element", key });
      continue;
    }

    const section = sectionOf(key);
    const allowed = section ? SECTION_ORIGINS[section] : undefined;
    if (allowed && !allowed.includes(record.origin)) issues.push({ code: "origin_mismatch", key });

    const confirmed = record.state === "user_confirmed";
    const hasProof = record.confirmedAt !== undefined && record.confirmedFingerprint !== undefined;
    if (confirmed && !hasProof) issues.push({ code: "confirmed_without_proof", key });
    if (!confirmed && (record.confirmedAt || record.confirmedFingerprint)) {
      issues.push({ code: "proof_without_confirmation", key });
    }
    if (confirmed && hasProof && record.confirmedFingerprint !== textFingerprint(element.text)) {
      issues.push({ code: "stale_confirmation", key });
    }
    if (record.state === "source_extracted" && !record.source) {
      issues.push({ code: "extracted_without_source", key });
    }
  }

  for (const entry of resume.experience) {
    const start = yearOf(entry.startDate);
    const end = yearOf(entry.endDate);
    const key = `experience/${entry.id}`;
    if (entry.current && entry.endDate.trim()) issues.push({ code: "contradiction", key });
    else if (start !== null && end !== null && end < start) {
      issues.push({ code: "contradiction", key });
    }
  }
  for (const entry of resume.education) {
    const start = yearOf(entry.startDate);
    const end = yearOf(entry.endDate);
    if (start !== null && end !== null && end < start) {
      issues.push({ code: "contradiction", key: `education/${entry.id}` });
    }
  }

  return issues;
}

/**
 * The keys a person can vouch for: the claims a CV makes about work, projects,
 * study, skills and certifications. Names, dates and contact details are the
 * document's furniture, not claims, and are not tracked.
 */
function isClaimKey(key: string): boolean {
  const [section, , field] = key.split("/");
  switch (section) {
    case "experience":
    case "projects":
      return field === "bullets";
    case "skills":
      return key.split("/").length === 2;
    case "education":
      return field === "degree";
    case "certifications":
      return field === "name";
    default:
      return false;
  }
}

/**
 * What an import found, as provenance: every claim in the document, recorded as
 * extracted from that import and confirmed by nobody. Confirming the import
 * confirms that the reading matches the file; it does not vouch for what the
 * file says, which stays the person's call, item by item.
 */
export function extractedProvenance(resume: Resume, importId: string): ProvenanceMap {
  let map: ProvenanceMap = {};
  for (const element of resumeElements(resume)) {
    if (!isClaimKey(element.key) || !element.text.trim()) continue;
    const origin = SECTION_ORIGINS[element.target.sectionId]?.[0];
    if (!origin) continue;
    map = recordExtracted(map, {
      key: element.key,
      origin,
      source: { kind: "import", importId },
    });
  }
  return map;
}

/**
 * The keys whose confirmation still holds for this document: confirmed, and the
 * text is the text that was confirmed. A consumer that wants facts asks here
 * rather than reading `state`, because a confirmation can be stale between an
 * edit and the next reconcile.
 */
export function confirmedFacts(map: ProvenanceMap, resume: Resume): Set<string> {
  const texts = new Map(resumeElements(resume).map((e) => [e.key, e.text]));
  const keys = new Set<string>();
  for (const [key, record] of Object.entries(map)) {
    const text = texts.get(key);
    if (
      record.state === "user_confirmed" &&
      text !== undefined &&
      record.confirmedFingerprint === textFingerprint(text)
    ) {
      keys.add(key);
    }
  }
  return keys;
}
