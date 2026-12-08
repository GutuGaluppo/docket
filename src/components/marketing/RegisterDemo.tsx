"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Stamp } from "@/components/docket/Stamp";

/**
 * The product in four beats, played once: a link is pasted, the ad is read,
 * the entry is filled and tagged, and the stamp comes down on number 047.
 *
 * This is the one piece of long motion on the public page, and it is
 * explanatory rather than decorative — it shows the sequence the copy beside
 * it describes. It plays once and stops; a loop would turn an explanation into
 * wallpaper. Every beat is a data attribute and every movement lives in
 * globals.css, so the timing reads in one place and runs on the compositor.
 *
 * Without JavaScript, or with reduced motion, the finished entry is shown.
 * Every company here is invented, as in the screenshots further down.
 */

const LINK = "jobs.meridianlabs.io/senior-frontend";
const TAGS = ["React", "TypeScript", "Next.js", "GraphQL"];

const PAST = [
  {
    no: "044",
    company: "Halden & Co",
    role: "Frontend Engineer",
    when: "12.08 · 10:04",
    state: "Applied",
  },
  {
    no: "045",
    company: "Quarry Systems",
    role: "UI Developer",
    when: "14.08 · 16:52",
    state: "Interview",
  },
  {
    no: "046",
    company: "Lumen Freight",
    role: "React Developer",
    when: "15.08 · 09:17",
    state: "Filed",
  },
];

/**
 * Beats, in milliseconds from the start. Not evenly spaced on purpose: the
 * typing is the only part the eye has to follow, the fill is quick because
 * the product is quick, and the stamp waits a breath so it lands as an event.
 */
const START = 900;
const PER_CHAR = 26;
const TYPED = START + LINK.length * PER_CHAR;
const BEATS = {
  read: TYPED + 260,
  filled: TYPED + 760,
  tagged: TYPED + 1260,
  stamped: TYPED + 2050,
};

type Step = "idle" | "typing" | "read" | "filled" | "tagged" | "stamped";
const ORDER: Step[] = ["idle", "typing", "read", "filled", "tagged", "stamped"];

export function RegisterDemo() {
  const [step, setStep] = useState<Step>("idle");
  const [chars, setChars] = useState(0);
  const timers = useRef<number[]>([]);

  const clear = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }, []);

  const play = useCallback(
    (delay: number) => {
      clear();
      const at = (ms: number, fn: () => void) =>
        timers.current.push(window.setTimeout(fn, ms - START + delay));

      setStep("idle");
      setChars(0);
      at(START, () => setStep("typing"));
      for (let i = 1; i <= LINK.length; i++) at(START + i * PER_CHAR, () => setChars(i));
      at(BEATS.read, () => setStep("read"));
      at(BEATS.filled, () => setStep("filled"));
      at(BEATS.tagged, () => setStep("tagged"));
      at(BEATS.stamped, () => setStep("stamped"));
    },
    [clear],
  );

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setChars(LINK.length);
      setStep("stamped");
      return;
    }
    play(START);
    return clear;
  }, [play, clear]);

  const reached = (s: Step) => ORDER.indexOf(step) >= ORDER.indexOf(s);

  return (
    <figure className="demo m-0" aria-labelledby="demo-caption">
      <figcaption id="demo-caption" className="sr-only">
        Animated example: a job link is pasted, the ad is read, and the entry is filled in, tagged
        with React, TypeScript, Next.js and GraphQL, and stamped as number 047.
      </figcaption>

      <div
        aria-hidden="true"
        className="demo-stage"
        data-typing={reached("typing") || undefined}
        data-read={reached("read") || undefined}
        data-filled={reached("filled") || undefined}
        data-tagged={reached("tagged") || undefined}
        data-stamped={reached("stamped") || undefined}
      >
        <div className="demo-bar">
          <span className="eyebrow demo-bar-label">Job link</span>
          <span className="demo-url">
            <span className="demo-url-text">{LINK.slice(0, chars)}</span>
            <span className="demo-caret" />
          </span>
          <span className="demo-go">Read ad</span>
        </div>

        <div className="demo-sheet">
          <div className="demo-head">
            <span className="eyebrow">Register · 2026</span>
            <span className="eyebrow demo-count">
              <span className="demo-count-roll">
                <span>46</span>
                <span>47</span>
              </span>
              &nbsp;entries
            </span>
          </div>

          {PAST.map((row) => (
            <div key={row.no} className="demo-row demo-row--past">
              <span className="demo-no">{row.no}</span>
              <span className="demo-who">
                <b>{row.company}</b>
                <span>{row.role}</span>
              </span>
              <span className="demo-when">
                {row.when}
                <span className="demo-state">{row.state}</span>
              </span>
            </div>
          ))}

          <div className="demo-row demo-row--new">
            <span className="demo-no">047</span>
            <span className="demo-who">
              <b>Meridian Labs</b>
              <span>Senior Frontend Developer</span>
              <span className="demo-tags">
                {TAGS.map((tag, i) => (
                  <span
                    key={tag}
                    className="tag demo-tag"
                    // Non-uniform: the first tag answers at once, the rest settle in.
                    style={{ "--d": `${[0, 60, 110, 150][i]}ms` } as React.CSSProperties}
                  >
                    {tag}
                  </span>
                ))}
              </span>
            </span>
            <span className="demo-stamp">
              <Stamp
                at={new Date("2026-08-16T23:41:00Z")}
                timezone="UTC"
                status="Applied"
                size={112}
              />
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="demo-replay"
        onClick={() => play(START / 3)}
        data-visible={reached("stamped") || undefined}
      >
        Replay ↺
      </button>
    </figure>
  );
}
