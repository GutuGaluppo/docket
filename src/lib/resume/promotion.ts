import type { Resume } from "./schema";
import { resumeElements } from "./target";

/**
 * Promoting a working copy to Master, as pure functions.
 *
 * The copy is a different document with its own ids (a copy that shared ids
 * with its original would let a recommendation aimed at one resolve against
 * the other), so lines are lined up by where they are and what they are called —
 * "Experience → Loudly — Frontend Engineer → Bullet 2" — not by id. The diff is
 * for the person to read before they agree; what promotion writes is the copy's
 * content, whole.
 */

export type LineChange = {
  /** Breadcrumb, outermost first. */
  path: string[];
  before: string;
  after: string;
  kind: "changed" | "added" | "removed";
};

/** Two lines with the same label (two "Bullet 1"s) are told apart by order. */
function indexByPath(resume: Resume): Map<string, { path: string[]; text: string }> {
  const seen = new Map<string, number>();
  const out = new Map<string, { path: string[]; text: string }>();
  for (const element of resumeElements(resume)) {
    const base = element.path.join(" → ");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.set(`${base}#${n}`, { path: element.path, text: element.text });
  }
  return out;
}

/** What replacing `master` with `copy` would change, line by line, in reading order. */
export function diffResumes(master: Resume, copy: Resume): LineChange[] {
  const before = indexByPath(master);
  const after = indexByPath(copy);
  const changes: LineChange[] = [];

  for (const [key, next] of after) {
    const previous = before.get(key);
    const was = previous?.text.trim() ?? "";
    const now = next.text.trim();
    if (was === now) continue;
    changes.push({
      path: next.path,
      before: previous?.text ?? "",
      after: next.text,
      kind: !previous || !was ? "added" : !now ? "removed" : "changed",
    });
  }
  for (const [key, previous] of before) {
    if (after.has(key) || !previous.text.trim()) continue;
    changes.push({ path: previous.path, before: previous.text, after: "", kind: "removed" });
  }
  return changes;
}

export type PromotionRefusal = "not_a_copy" | "master_changed" | "nothing_to_promote";

/**
 * Whether a copy may become its parent's content.
 *
 * `master_changed` is the one that matters: if the Master was edited after the
 * copy was made, promoting would silently throw that edit away. The reply names
 * it instead and the person decides what to do — nothing here overwrites
 * something the copy never saw.
 */
export function promotionRefusal(input: {
  hasParent: boolean;
  baseContentHash: string | null;
  masterContentHash: string;
  changes: number;
}): PromotionRefusal | null {
  if (!input.hasParent || !input.baseContentHash) return "not_a_copy";
  if (input.baseContentHash !== input.masterContentHash) return "master_changed";
  if (input.changes === 0) return "nothing_to_promote";
  return null;
}
