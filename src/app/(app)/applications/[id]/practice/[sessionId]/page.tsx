import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuizRunner } from "@/components/applications/QuizRunner";
import { CV_ANALYSIS_ENABLED } from "@/lib/features";
import { requireScope } from "@/server/auth/session";
import { getSessionForClient } from "@/server/db/queries/training";

export const metadata: Metadata = { title: "Quiz" };

/**
 * One quiz. What is read here is what the browser is allowed to see: the
 * questions and the options, and the feedback for what has already been
 * answered. Another account's session and a missing one are the same 404.
 */
export default async function PracticePage({
  params,
}: {
  params: Promise<{ id: string; sessionId: string }>;
}) {
  if (!CV_ANALYSIS_ENABLED) notFound();

  const { id, sessionId } = await params;
  const scope = await requireScope();
  const session = await getSessionForClient(scope, sessionId);
  if (!session) notFound();

  return (
    <QuizRunner
      sessionId={session.id}
      applicationId={id}
      questions={session.questions}
      initialFeedback={session.feedback}
      status={session.status}
    />
  );
}
