import Link from "next/link";

import type { ScheduledInterview } from "@/server/db/queries/interviews";
import { CancelInterviewButton } from "./CancelInterviewButton";

/** "Fri 27 Nov 14:00", read in the zone the interview was booked in. */
function when(item: ScheduledInterview): string {
  const timeZone = item.timezone ?? "UTC";
  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  }).format(item.startsAt);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(item.startsAt);
  return `${day} ${time}`;
}

/**
 * Every interview still ahead, whatever month the grid shows. The grid answers
 * "what is on which day"; this answers "what do I have", and it is where an
 * interview is downloaded or called off.
 */
export function ComingUp({ interviews }: { interviews: readonly ScheduledInterview[] }) {
  return (
    <section className="cal-upcoming" aria-labelledby="coming-up">
      <h2 id="coming-up" className="today-section-title">
        Coming up
      </h2>
      {interviews.length === 0 ? (
        <p className="text-muted">Nothing booked. An interview always belongs to an application.</p>
      ) : (
        interviews.map((item) => (
          <div key={item.id} className="cal-upcoming-row">
            <span className="cal-upcoming-when">{when(item)}</span>
            <span className="cal-upcoming-what">
              <Link href={`/applications/${item.applicationId}`}>{item.company}</Link> {item.title}
            </span>
            <Link href={`/calendar/event/${item.id}`} prefetch={false} className="act act--small">
              Download event
            </Link>
            <CancelInterviewButton id={item.id} label={`${item.title} with ${item.company}`} />
          </div>
        ))
      )}
    </section>
  );
}
