import type { NextRequest } from "next/server";

import { CV_ANALYSIS_ENABLED, CV_ANALYSIS_UNAVAILABLE } from "@/lib/features";
import { cvPdfFilename, cvToPdf } from "@/lib/export/cv-pdf";
import { getScope } from "@/server/auth/session";
import { getResume, getRevision } from "@/server/db/queries/resumes";

/**
 * The CV as a PDF: the one you are working on, or a recorded version of it.
 *
 * Distinct from the register export, which prints applications. Everything is
 * read through the caller's own scope, so another account's id and a missing
 * one answer the same way, and what comes back is exactly what the CV says.
 */
export async function GET(request: NextRequest) {
  if (!CV_ANALYSIS_ENABLED) return new Response(CV_ANALYSIS_UNAVAILABLE, { status: 404 });

  const scope = await getScope();
  if (!scope) return new Response("Sign in first.", { status: 401 });

  const revisionId = request.nextUrl.searchParams.get("revision");
  if (revisionId !== null && !/^[A-Za-z0-9-]{1,64}$/.test(revisionId)) {
    return new Response("That version was not found.", { status: 404 });
  }

  const content = revisionId
    ? (await getRevision(scope, revisionId))?.content
    : (await getResume(scope))?.content;
  if (!content) return new Response("That CV was not found.", { status: 404 });

  return new Response(cvToPdf(content), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${cvPdfFilename(content)}"`,
      "cache-control": "no-store",
    },
  });
}
