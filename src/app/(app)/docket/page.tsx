import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";

import { PageTitleBeacon } from "@/components/shell/PageTitle";
import { RegisterRow } from "@/components/docket/RegisterRow";
import { Bar, Placeholder } from "@/components/Skeleton";
import { formatStamp } from "@/lib/format";
import {
  DEFAULT_QUIET_DAYS,
  dayLabel,
  longDate,
  needsYouHeadline,
  quietEntries,
  timeLabel,
} from "@/lib/today";
import { getFunnel } from "@/server/db/queries/analytics";
import { getEntryCounts, listEntries, type Entry } from "@/server/db/queries/applications";
import { listInterviews, type ScheduledInterview } from "@/server/db/queries/interviews";
import { getFollowUpDays } from "@/server/db/queries/reminders";
import { listStages } from "@/server/db/queries/stages";
import { requireScope } from "@/server/auth/session";

export const metadata: Metadata = { title: "Today" };

/**
 * Today: the desk, read as a list of what needs the person rather than a
 * dashboard of what happened.
 *
 * Everything listed is a fact from their own register. An interview is on it
 * because they scheduled one; an application is on it because it has sat in
 * the first column of their board for longer than their follow-up interval.
 * Nothing is suggested that the data does not already say.
 */

/** How far ahead the desk looks for interviews. Further out is the calendar's job. */
const HORIZON_DAYS = 14;
/** Below the lead interview: how many more of each kind before handing over. */
const MORE_INTERVIEWS = 2;
const MORE_QUIET = 3;
const LATEST = 5;

type Agenda = {
  interviews: ScheduledInterview[];
  quiet: Array<Entry & { daysQuiet: number }>;
  quietDays: number;
  funnel: Array<{ stage: string; n: number }>;
  total: number;
  open: number;
  rejected: number;
};

async function loadAgenda(): Promise<Agenda> {
  const scope = await requireScope();
  const now = new Date();
  const [interviews, stages, open, followUpDays, funnel, counts] = await Promise.all([
    listInterviews(scope, { from: now, to: new Date(now.getTime() + HORIZON_DAYS * 86_400_000) }),
    listStages(scope),
    listEntries(scope, { filter: "open" }),
    getFollowUpDays(scope),
    getFunnel(scope),
    getEntryCounts(scope),
  ]);

  const quietDays = followUpDays ?? DEFAULT_QUIET_DAYS;
  const start = new Set(stages.filter((s) => s.kind === "start").map((s) => s.name));

  return {
    interviews,
    quiet: quietEntries(open, start, quietDays, now),
    quietDays,
    funnel,
    total: counts.total,
    open: counts.open,
    rejected: counts.rejected,
  };
}

function Header({ agenda, timeZone }: { agenda: Agenda; timeZone: string | null }) {
  // What the panel lists, not everything that could be listed: a headline of
  // "22 things need you" over three rows is a number nobody can act on. The
  // rest is counted in words at the foot of the panel.
  const count =
    Math.min(agenda.interviews.length, 1 + MORE_INTERVIEWS) +
    Math.min(agenda.quiet.length, MORE_QUIET);

  return (
    <header className="today-head">
      <h1 className="today-title">{needsYouHeadline(count)}</h1>
      <p className="today-sub">
        {longDate(new Date(), timeZone)}.{" "}
        {agenda.open === 0
          ? "Nothing is waiting on an answer."
          : `${agenda.open} application${agenda.open === 1 ? " is" : "s are"} still waiting on an answer.`}
      </p>
    </header>
  );
}

function NeedsYou({ agenda }: { agenda: Agenda }) {
  const [lead, ...later] = agenda.interviews;
  const quiet = agenda.quiet.slice(0, MORE_QUIET);
  const hiddenQuiet = agenda.quiet.length - quiet.length;
  const hiddenInterviews = Math.max(0, later.length - MORE_INTERVIEWS);

  if (!lead && quiet.length === 0) {
    return (
      <section aria-label="Needs you" className="needs needs--clear">
        <p className="needs-clear-title">Nothing is due.</p>
        <p className="needs-clear-note">
          No interview in the next {HORIZON_DAYS} days, and nothing has gone quiet for{" "}
          {agenda.quietDays} days or more.
        </p>
        <Link href="/docket/new" className="btn no-underline">
          Stamp an application
        </Link>
      </section>
    );
  }

  return (
    <section aria-label="Needs you" className="needs">
      {lead && (
        <div className="needs-lead">
          <div className="needs-when">
            <span className="needs-day">{dayLabel(lead.startsAt, lead.timezone)}</span>
            <span className="needs-time">{timeLabel(lead.startsAt, lead.timezone)}</span>
          </div>
          <div className="needs-what">
            <span className="needs-kind">{lead.title}</span>
            <h2 className="needs-company">{lead.company}</h2>
            <p className="needs-detail">
              {lead.position}
              {lead.location ? ` · ${lead.location}` : ""}
            </p>
          </div>
          <div className="needs-actions">
            <Link
              href={`/applications/${lead.applicationId}`}
              className="needs-btn needs-btn--solid"
            >
              Open file
            </Link>
            <Link href="/calendar" className="needs-btn needs-btn--ghost">
              Calendar
            </Link>
          </div>
        </div>
      )}

      {later.slice(0, MORE_INTERVIEWS).map((interview) => (
        <div key={interview.id} className="needs-row">
          <div className="needs-row-when">
            <b>{dayLabel(interview.startsAt, interview.timezone)}</b>
            <span>{timeLabel(interview.startsAt, interview.timezone)}</span>
          </div>
          <div className="needs-row-what">
            <b>
              {interview.title} · {interview.company}
            </b>
            <span>{interview.position}</span>
          </div>
          <Link href={`/applications/${interview.applicationId}`} className="needs-btn">
            Open file
          </Link>
        </div>
      ))}

      {quiet.map((entry) => (
        <div key={entry.id} className="needs-row">
          <div className="needs-row-when">
            <b className="text-flag">{entry.daysQuiet} days quiet</b>
            <span>sent {formatStamp(entry.createdAt, entry.timezone).date}</span>
          </div>
          <div className="needs-row-what">
            <b>Follow up with {entry.company}</b>
            <span>{entry.position}</span>
          </div>
          <Link href={`/applications/${entry.id}`} className="needs-btn">
            Open file
          </Link>
        </div>
      ))}

      {hiddenInterviews > 0 && (
        <p className="needs-more">
          {hiddenInterviews} more interview{hiddenInterviews === 1 ? "" : "s"} in the next{" "}
          {HORIZON_DAYS} days.{" "}
          <Link href="/calendar" className="link-quiet">
            Open the calendar
          </Link>
        </p>
      )}

      {hiddenQuiet > 0 && (
        <p className="needs-more">
          {hiddenQuiet} more {hiddenQuiet === 1 ? "has" : "have"} been quiet as long.{" "}
          <Link href="/board" className="link-quiet">
            Open the board
          </Link>
        </p>
      )}
    </section>
  );
}

function WhereItStands({ agenda }: { agenda: Agenda }) {
  const max = Math.max(1, ...agenda.funnel.map((row) => row.n));

  return (
    <aside aria-label="Where it stands" className="stands">
      <h2 className="stands-title">Where it stands</h2>
      {agenda.funnel.map((row) => (
        <div key={row.stage} className="stands-row">
          <div className="stands-label">
            <span>{row.stage}</span>
            <b>{row.n}</b>
          </div>
          <div className="stands-track" aria-hidden="true">
            <div className="stands-bar" style={{ width: `${(row.n / max) * 100}%` }} />
          </div>
        </div>
      ))}
      <p className="stands-foot">
        {agenda.total} stamped in total.{" "}
        <Link href="/archive" className="link-quiet">
          {agenda.rejected} filed in the archive
        </Link>
        .
      </p>
    </aside>
  );
}

async function Desk({ agenda, latest }: { agenda: Promise<Agenda>; latest: Promise<Entry[]> }) {
  const [data, entries] = await Promise.all([agenda, latest]);
  const timeZone = entries[0]?.timezone ?? null;

  return (
    <>
      <Header agenda={data} timeZone={timeZone} />
      <div className="today-grid">
        <NeedsYou agenda={data} />
        <WhereItStands agenda={data} />
      </div>
    </>
  );
}

async function Latest({ entries }: { entries: Promise<Entry[]> }) {
  const rows = (await entries).slice(0, LATEST);

  if (rows.length === 0) {
    return (
      <div className="panel panel-pad text-center">
        <p className="eyebrow mb-2.5 text-stamp">Blank register</p>
        <p className="text-sm text-muted">
          Nothing has been stamped yet.{" "}
          <Link href="/docket/new" className="border-b border-stamp text-ink">
            Record your first application
          </Link>
          , or{" "}
          <Link href="/docket/import" className="border-b border-stamp text-ink">
            import what you already have
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="reg-list">
      {rows.map((entry) => (
        <RegisterRow key={entry.id} entry={entry} />
      ))}
    </div>
  );
}

export default function TodayPage() {
  const agenda = loadAgenda();
  const latest = requireScope().then((scope) => listEntries(scope, { filter: "all" }));

  return (
    <>
      <PageTitleBeacon title="Today" />
      <div className="flex flex-col gap-10">
        <Suspense
          fallback={
            <Placeholder label="today" className="flex flex-col gap-6">
              <Bar className="h-11 w-2/3" />
              <Bar className="h-64 w-full" />
            </Placeholder>
          }
        >
          <Desk agenda={agenda} latest={latest} />
        </Suspense>

        <section className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="today-section-title">Latest entries</h2>
            <Link href="/applications" className="link-quiet">
              See all applications
            </Link>
          </div>
          <Suspense
            fallback={
              <Placeholder label="the latest entries" className="flex flex-col gap-2.5">
                <Bar className="h-20 w-full" />
                <Bar className="h-20 w-full" />
                <Bar className="h-20 w-full" />
              </Placeholder>
            }
          >
            <Latest entries={latest} />
          </Suspense>
        </section>
      </div>
    </>
  );
}
