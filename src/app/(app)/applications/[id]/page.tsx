import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { JobIntelligence } from "@/components/applications/JobIntelligence";
import { ReopenButton } from "@/components/archive/ReopenButton";
import { DeleteEntryButton } from "@/components/docket/DeleteEntryButton";
import { PageTitleBeacon } from "@/components/shell/PageTitle";
import { RejectionButton } from "@/components/docket/RejectionButton";
import { Stamp } from "@/components/docket/Stamp";
import { Bar, Placeholder } from "@/components/Skeleton";
import { CV_ANALYSIS_ENABLED } from "@/lib/features";
import { elapsed, formatStamp, protocolNumber } from "@/lib/format";
import { requireScope } from "@/server/auth/session";
import { getEntryDossier, type EntryDossier } from "@/server/db/queries/applications";

export const metadata: Metadata = { title: "Entry" };

/**
 * One application, whole — laid out as a case file: a numbered tab, a sheet
 * with the company in large type and the stamp beside it, the things that can
 * be done about it in one row, and the record itself behind two tabs.
 *
 * This replaces the panel that used to open over a listing. A panel was the
 * right shape when the only thing worth reading was the advert; it is the wrong
 * shape for a page you arrive at straight after stamping an entry, want to send
 * to somebody, or want to keep open in a tab while writing a cover letter. A
 * page has a URL, a back button and room for the whole record — the panel had
 * none of the three.
 *
 * The layout is a brief: the account of the role on the left, the facts and the
 * things that can be done about them on the right, where they stay in reach
 * while a long advert is read.
 */
type Tab = "job" | "timeline";

/** "Interview tomorrow at 14:00." from the next interview, if there is one. */
function nextInterviewLine(entry: EntryDossier, now: Date): string | null {
  const next = entry.interviews.find((interview) => interview.startsAt >= now);
  if (!next) return null;
  const { date, time } = formatStamp(next.startsAt, next.timezone);
  return `${next.title} on ${date} at ${time}.`;
}

type Moment = { key: string; at: Date; zone: string | null; what: string };

/** Interviews and stage changes in one list, newest first. */
function timeline(entry: EntryDossier): Moment[] {
  const moments: Moment[] = [
    ...entry.events.map((event) => ({
      key: `e-${event.id}`,
      at: event.occurredAt,
      zone: entry.timezone,
      what: event.note ? `${event.stageName} — ${event.note}` : event.stageName,
    })),
    ...entry.interviews.map((interview) => ({
      key: `i-${interview.id}`,
      at: interview.startsAt,
      zone: interview.timezone,
      what: `${interview.title}, ${interview.durationMinutes} min${
        interview.location ? ` — ${interview.location}` : ""
      }`,
    })),
  ];
  return moments.sort((a, b) => b.at.getTime() - a.at.getTime());
}

async function Sheet({ id, tab, stamped }: { id: string; tab: Tab; stamped: boolean }) {
  const scope = await requireScope();

  // Scoped, so another account's id and a deleted one both arrive here as null
  // — and both leave as the same 404. The two must stay indistinguishable.
  const entry: EntryDossier | null = await getEntryDossier(scope, id);
  if (!entry) notFound();

  const label = `${entry.company} — ${entry.position}`;
  const location = [entry.city, entry.country].filter(Boolean).join(", ");
  const rejected = entry.rejectedAt != null;
  const status = rejected
    ? `Rejected${entry.rejectedAtStage ? ` at ${entry.rejectedAtStage}` : ""}`
    : (entry.stage ?? "In play");
  const tail = rejected
    ? "Filed as rejected."
    : (nextInterviewLine(entry, new Date()) ?? `Stamped ${elapsed(entry.createdAt)}.`);
  const moments = timeline(entry);
  const tabs: { key: Tab; name: string }[] = [
    { key: "job", name: "Job" },
    { key: "timeline", name: `Timeline${moments.length ? ` (${moments.length})` : ""}` },
  ];

  return (
    <div className="file">
      <PageTitleBeacon title={entry.company} />
      {/* Arriving straight from the form: say it was recorded, by number, and
          offer the two next steps the form used to. The stamp presses once. */}
      {stamped && (
        <div role="status" className="file-stamped">
          <span>
            <b>Nº {protocolNumber(entry.protocolNumber)} is on the record.</b> Everything below is
            what was stored.
          </span>
          <span className="flex flex-wrap gap-2">
            <Link href="/docket/new" className="act act--small">
              Stamp another
            </Link>
            <Link href="/docket" className="act act--small">
              Back to Today
            </Link>
          </span>
        </div>
      )}
      <div className="file-tab">Nº {protocolNumber(entry.protocolNumber)}</div>

      <article className="file-sheet">
        <header className="file-head">
          <div className="file-identity">
            <h1 className="file-company">{entry.company}</h1>
            <p className="file-line">
              {entry.position}
              {location ? `, ${location}` : ""}. {tail}
            </p>
            <div className="file-cta">
              {!rejected && (
                <Link href="/calendar" className="act act--solid">
                  Schedule an interview
                </Link>
              )}
              {CV_ANALYSIS_ENABLED && (
                <Link href="/cv" className="act">
                  Read your CV against this advert
                </Link>
              )}
              <Link href="/board" className="act">
                See it on the board
              </Link>
            </div>
          </div>
          <span className={stamped ? "stamp-press" : undefined}>
            <Stamp
              at={entry.createdAt}
              timezone={entry.timezone}
              status={entry.stage}
              rejected={rejected}
              size={180}
            />
          </span>
        </header>

        <div className="file-actions">
          <Link href={`/applications/${entry.id}/edit`} className="act act--small">
            Edit this entry
          </Link>
          {rejected ? (
            <ReopenButton id={entry.id} label={label} className="act act--small" />
          ) : (
            <RejectionButton id={entry.id} label={label} className="act act--small" />
          )}
          <DeleteEntryButton
            id={entry.id}
            label={label}
            redirectTo="/applications"
            className="act act--small act--danger"
          />
        </div>

        <nav className="file-tabs" aria-label="Entry sections">
          {tabs.map((item) => (
            <Link
              key={item.key}
              href={
                item.key === "job"
                  ? `/applications/${entry.id}`
                  : `/applications/${entry.id}?tab=${item.key}`
              }
              scroll={false}
              className="file-tabs-link"
              aria-current={tab === item.key ? "page" : undefined}
            >
              {item.name}
            </Link>
          ))}
        </nav>

        {tab === "job" ? (
          <div className="file-job">
            <div className="file-read">
              <section>
                <h2 className="file-h2">Job description</h2>
                {entry.jobDescription ? (
                  <div className="sheet-advert">{entry.jobDescription}</div>
                ) : (
                  <div className="file-empty">
                    No advert was stored with this entry.{" "}
                    <Link href={`/applications/${entry.id}/edit`}>Paste it in</Link> and the stack
                    will be read from it.
                  </div>
                )}
              </section>

              {CV_ANALYSIS_ENABLED && (
                <JobIntelligence entryId={entry.id} jobDescription={entry.jobDescription} />
              )}

              {entry.notes && (
                <section>
                  <h2 className="file-h2">Notes</h2>
                  <p className="whitespace-pre-wrap">{entry.notes}</p>
                </section>
              )}

              {entry.rejectionNote && (
                <section>
                  <h2 className="file-h2">What they said</h2>
                  <p className="whitespace-pre-wrap">{entry.rejectionNote}</p>
                </section>
              )}
            </div>

            <aside className="file-aside">
              <dl className="file-facts">
                <dt>City</dt>
                <dd>{location || "—"}</dd>
                <dt>Website</dt>
                <dd>
                  {entry.website ? (
                    <a
                      href={`https://${entry.website}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all"
                    >
                      {entry.website}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
                <dt>Stamped</dt>
                <dd>{formatStamp(entry.createdAt, entry.timezone).date}</dd>
                <dt>Waiting</dt>
                <dd>{elapsed(entry.createdAt)}</dd>
                <dt>Status</dt>
                <dd>{status}</dd>
              </dl>

              {entry.tags.length > 0 && (
                <div>
                  <h2 className="file-h3">Stack</h2>
                  <div className="file-chips">
                    {entry.tags.map((tag) => (
                      <span key={tag} className="file-chip">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {entry.benefits.length > 0 && (
                <div>
                  <h2 className="file-h3">Benefits</h2>
                  <div className="file-chips">
                    {entry.benefits.map((benefit) => (
                      <span key={benefit} className="file-chip">
                        {benefit}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-xs leading-relaxed text-muted">
                The number and the stamp are not editable — they are the two facts the register
                asserts. Everything else about the role can be corrected.
              </p>
            </aside>
          </div>
        ) : moments.length > 0 ? (
          <ol className="file-timeline">
            {moments.map((moment) => {
              const { date, time } = formatStamp(moment.at, moment.zone);
              return (
                <li key={moment.key}>
                  <span className="file-timeline-when">
                    {date} {time}
                  </span>
                  <span>{moment.what}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="file-empty">Nothing has happened to this entry since it was stamped.</div>
        )}
      </article>
    </div>
  );
}

export default async function EntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; stamped?: string }>;
}) {
  const [{ id }, { tab, stamped }] = await Promise.all([params, searchParams]);

  return (
    <>
      <Link href="/applications" className="eyebrow text-muted hover:text-stamp">
        ← All applications
      </Link>

      <Suspense
        fallback={
          <Placeholder label="the entry" className="mt-6 flex flex-col gap-5">
            <Bar className="h-16 w-80" />
            <Bar className="h-64 w-full" />
          </Placeholder>
        }
      >
        <Sheet id={id} tab={tab === "timeline" ? "timeline" : "job"} stamped={stamped === "1"} />
      </Suspense>
    </>
  );
}
