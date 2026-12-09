import { resumeSchema, type Resume } from "@/lib/resume/schema";

/**
 * The CV inside one of Docket's own exports, if there is one worth bringing back.
 *
 * Only the document and its title are read. The provenance map, the snapshots
 * and the change history in the file are left where they are: a confirmation is
 * the person's act, performed on the server at the moment they make it, and a
 * file that could carry one in would be a way to forge one. Words that arrive
 * this way start unconfirmed, like any other import, and the person vouches for
 * them again.
 */
export function cvFromExport(text: string): { title: string; content: Resume } | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return null;
  }

  const cv = data && typeof data === "object" ? (data as { cv?: unknown }).cv : null;
  if (!cv || typeof cv !== "object") return null;

  const { title, content } = cv as { title?: unknown; content?: unknown };
  const parsed = resumeSchema.safeParse(content);
  if (!parsed.success) return null;

  const name = typeof title === "string" ? title.trim().slice(0, 120) : "";
  return { title: name ? `${name} (imported)`.slice(0, 120) : "Imported CV", content: parsed.data };
}
