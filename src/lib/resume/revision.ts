import type { ClaimRecord, ProvenanceMap } from "./provenance";

/**
 * What makes two snapshots "the same CV", and what may not enter the provenance
 * map by the back door. Pure, so the server and the tests share one answer.
 */

export const REVISION_KINDS = ["master", "derived"] as const;
export type RevisionKind = (typeof REVISION_KINDS)[number];

/**
 * JSON with object keys sorted at every level, so the same document hashes the
 * same whatever order its keys were stored in. Arrays keep their order: the
 * order of bullets is part of the document.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

function sameRecord(a: ClaimRecord, b: ClaimRecord): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/**
 * Keys that arrive as `user_confirmed` without already being exactly that in
 * the stored map. A confirmation is the person's act, performed by
 * `confirmClaim` on the server with the server's clock; a map that carries a new
 * one from anywhere else is forged or stale, and is refused.
 */
export function newConfirmations(stored: ProvenanceMap, incoming: ProvenanceMap): string[] {
  const keys: string[] = [];
  for (const [key, record] of Object.entries(incoming)) {
    if (record.state !== "user_confirmed") continue;
    const before = stored[key];
    if (!before || before.state !== "user_confirmed" || !sameRecord(before, record)) {
      keys.push(key);
    }
  }
  return keys;
}
