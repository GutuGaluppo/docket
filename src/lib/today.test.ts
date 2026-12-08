import { describe, expect, it } from "vitest";

import { dayLabel, needsYouHeadline, quietEntries, timeLabel } from "./today";

const now = new Date("2026-12-09T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

const entry = (id: string, stage: string | null, age: number, rejected = false) => ({
  id,
  company: `Company ${id}`,
  position: "Engineer",
  stage,
  rejectedAt: rejected ? daysAgo(1) : null,
  createdAt: daysAgo(age),
});

describe("quietEntries", () => {
  const start = new Set(["Application sent"]);

  it("lists only open entries still in a starting stage past the interval", () => {
    const result = quietEntries(
      [
        entry("a", "Application sent", 20),
        entry("b", "Application sent", 5),
        entry("c", "Interviewing", 30),
        entry("d", "Application sent", 40, true),
        entry("e", null, 50),
      ],
      start,
      14,
      now,
    );
    expect(result.map((e) => e.id)).toEqual(["a"]);
    expect(result[0]?.daysQuiet).toBe(20);
  });

  it("puts the longest wait first", () => {
    const result = quietEntries(
      [entry("a", "Application sent", 15), entry("b", "Application sent", 30)],
      start,
      14,
      now,
    );
    expect(result.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("counts the boundary day as quiet", () => {
    expect(quietEntries([entry("a", "Application sent", 14)], start, 14, now)).toHaveLength(1);
  });
});

describe("needsYouHeadline", () => {
  it("reads in words", () => {
    expect(needsYouHeadline(0)).toBe("Nothing needs you today");
    expect(needsYouHeadline(1)).toBe("One thing needs you");
    expect(needsYouHeadline(3)).toBe("Three things need you");
    expect(needsYouHeadline(12)).toBe("12 things need you");
  });
});

describe("dayLabel", () => {
  it("names today and tomorrow in the interview's timezone", () => {
    expect(dayLabel(new Date("2026-12-09T18:00:00Z"), "Europe/Berlin", now)).toBe("Today");
    expect(dayLabel(new Date("2026-12-10T09:00:00Z"), "Europe/Berlin", now)).toBe("Tomorrow");
  });

  it("does not roll an evening call into the next day", () => {
    // 23:30 UTC on the 9th is 00:30 on the 10th in Berlin, but 18:30 the 9th in New York.
    const late = new Date("2026-12-09T23:30:00Z");
    expect(dayLabel(late, "America/New_York", now)).toBe("Today");
    expect(dayLabel(late, "Europe/Berlin", now)).toBe("Tomorrow");
  });

  it("falls back to a short date further out", () => {
    expect(dayLabel(new Date("2026-12-15T09:00:00Z"), "Europe/Berlin", now)).toBe("Tue 15 Dec");
  });
});

describe("timeLabel", () => {
  it("uses a 24-hour clock in the given timezone", () => {
    expect(timeLabel(new Date("2026-12-10T13:00:00Z"), "Europe/Berlin")).toBe("14:00");
  });
});
