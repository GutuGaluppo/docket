import Link from "next/link";

import type { ScheduledInterview } from "@/server/db/queries/interviews";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday-first, because a working week is what this calendar is about. */
function gridStart(month: Date): Date {
  const first = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  const weekday = (first.getUTCDay() + 6) % 7;
  first.setUTCDate(first.getUTCDate() - weekday);
  return first;
}

/** Calendar cells are plain dates, built at UTC midnight. */
const cellKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Which cell an interview belongs in, read in the zone it was scheduled in.
 * Bucketing by UTC would put a 09:00 Auckland interview on the day before.
 */
const localDayKey = (date: Date, timeZone: string | null) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

export function MonthGrid({
  month,
  interviews,
  today,
}: {
  month: Date;
  interviews: readonly ScheduledInterview[];
  today: Date;
}) {
  const start = gridStart(month);
  const days = Array.from({ length: 42 }, (_, i) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + i);
    return date;
  });

  const byDay = new Map<string, ScheduledInterview[]>();
  for (const item of interviews) {
    const key = localDayKey(item.startsAt, item.timezone);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }

  const thisMonth = month.getUTCMonth();
  const todayKey = cellKey(today);

  // Each interview in a cell is a link to the application it belongs to: the
  // file is what a person wants the day before. Downloading and cancelling live
  // in the list under the month, where there is room to say which is which.
  return (
    <div className="overflow-x-auto">
      <div className="cal-grid">
        {WEEKDAYS.map((day) => (
          <div key={day} className="cal-weekday">
            {day}
          </div>
        ))}

        {days.map((date) => {
          const key = cellKey(date);
          const items = byDay.get(key) ?? [];
          const outside = date.getUTCMonth() !== thisMonth;
          const isToday = key === todayKey;

          return (
            <div key={key} className="cal-day" data-outside={outside || undefined}>
              <span className="cal-num" data-today={isToday || undefined}>
                {date.getUTCDate()}
              </span>
              {items.map((item) => (
                <Link
                  key={item.id}
                  href={`/applications/${item.applicationId}`}
                  className="cal-item"
                >
                  <b>
                    {new Intl.DateTimeFormat("en-GB", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                      timeZone: item.timezone ?? "UTC",
                    }).format(item.startsAt)}
                  </b>{" "}
                  {item.company}
                </Link>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
