/**
 * The arithmetic behind the Today page, kept pure so it can be tested without a
 * database or a clock.
 *
 * Nothing here invents a task. Every item the page lists is either an interview
 * the person scheduled or an application that has sat in the first column of
 * their own board for longer than the follow-up interval — a fact about the
 * register, not advice.
 */

const DAY = 86_400_000;

/** Used when the person has not chosen a follow-up interval in Settings. */
export const DEFAULT_QUIET_DAYS = 14;

export type QuietCandidate = {
  id: string;
  company: string;
  position: string;
  stage: string | null;
  rejectedAt: Date | null;
  createdAt: Date;
};

export type QuietEntry<T extends QuietCandidate> = T & { daysQuiet: number };

/**
 * Applications still in a starting column after `days` days, longest wait first.
 *
 * "Starting column" is the stage kind the board itself marks as the start, so
 * a renamed first column still counts and an entry the person moved along never
 * does. Filed entries are excluded: a refusal is an answer.
 */
export function quietEntries<T extends QuietCandidate>(
  entries: readonly T[],
  startStages: ReadonlySet<string>,
  days: number,
  now: Date = new Date(),
): QuietEntry<T>[] {
  return entries
    .filter((entry) => entry.rejectedAt == null)
    .filter((entry) => entry.stage != null && startStages.has(entry.stage))
    .map((entry) => ({
      ...entry,
      daysQuiet: Math.floor((now.getTime() - entry.createdAt.getTime()) / DAY),
    }))
    .filter((entry) => entry.daysQuiet >= days)
    .sort((a, b) => b.daysQuiet - a.daysQuiet);
}

/** The headline counts what is listed, in words, because it is read not scanned. */
export function needsYouHeadline(count: number): string {
  if (count === 0) return "Nothing needs you today";
  if (count === 1) return "One thing needs you";
  const words = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  return `${words[count] ?? count} things need you`;
}

function dayKey(date: Date, timeZone?: string | null): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone ?? undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * "Today", "Tomorrow", or a short weekday and date — in the timezone the
 * interview was scheduled in, so an evening call is not filed under the next
 * day because the server runs on UTC.
 */
export function dayLabel(date: Date, timeZone?: string | null, now: Date = new Date()): string {
  const key = dayKey(date, timeZone);
  if (key === dayKey(now, timeZone)) return "Today";
  if (key === dayKey(new Date(now.getTime() + DAY), timeZone)) return "Tomorrow";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone ?? undefined,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function timeLabel(date: Date, timeZone?: string | null): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone ?? undefined,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** The long date under the headline, e.g. "Wednesday 9 December". */
export function longDate(now: Date = new Date(), timeZone?: string | null): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone ?? undefined,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);
}
