import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";

import { HeroDetector } from "@/components/marketing/HeroDetector";
import { RegisterDemo } from "@/components/marketing/RegisterDemo";
import { Reveal } from "@/components/marketing/Reveal";
import { StepArt, type Step } from "@/components/marketing/StepArt";
import { Stamp } from "@/components/docket/Stamp";
import { Track } from "@/components/analytics/Track";
import { EVENTS } from "@/lib/analytics/events";
import { priceFor } from "@/lib/pricing";

const DESCRIPTION =
  "A numbered register of the jobs you applied for. Drop the job link and we track the rest: every application gets its own number, date, time and the tech stack, tagged automatically. Export or delete everything whenever you want.";

export const metadata: Metadata = {
  // `absolute` opts out of the root layout's "%s · Docket" template, which
  // would otherwise append the brand to a title that already opens with it.
  title: { absolute: "Docket — every application you send, on the record" },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
};

/** One label, three places. Changing it here changes it everywhere. */
const CTA = "Start your docket";

const STEPS: ReadonlyArray<{ art: Step; title: string; body: string }> = [
  {
    art: "link",
    title: "Drop the job link",
    body: "Straight from the tab you already have open. We read the ad and fill the fields — company, role, city — so there is nothing to type first.",
  },
  {
    art: "tags",
    title: "Check the tags",
    body: "About a hundred technologies are recognised by name and by nickname. Remove what does not belong, add what was missed.",
  },
  {
    art: "stamp",
    title: "Stamp it",
    body: "The entry takes the next number in your register and a stamp with the local date and time. That part is never editable.",
  },
];

const SHOTS = [
  {
    src: "/shots/register.png",
    dark: "/shots/register-dark.png",
    height: 900,
    caption: "The register. Search, sort, export.",
    alt: "The register: numbered entries with company, position, stack tags and a violet stamp carrying the date and time.",
  },
  {
    src: "/shots/board.png",
    dark: "/shots/board-dark.png",
    height: 460,
    caption: "The board. Columns you name yourself.",
    alt: "The board: columns from Application sent to Offer received, with cards carrying protocol numbers and stack tags.",
  },
];

const FAQ = [
  {
    q: "What happens to my entries if I stop paying?",
    a: "Nothing is deleted. Pro features go read-only with a mark on them, and everything you recorded stays readable and exportable. Losing someone's data because a card expired is not a retention strategy.",
  },
  {
    q: "Can I export everything?",
    a: "Yes, at any moment, without asking. CSV for spreadsheets and complete JSON for everything else — entries, tags, stage history, timestamps. Both are one click in Settings, on the free plan too.",
  },
  {
    q: "Does it work for ads in other languages?",
    a: "The detector matches technology names, and those are written the same way in a German, Portuguese or English ad. The surrounding prose does not matter. The interface itself is English for now.",
  },
  {
    q: "Does the report count as proof of job seeking for the Jobcenter?",
    a: "The export lists every application with company, position, city and the exact date and time it was sent, in order and numbered. Whether your case worker accepts that format is between you and them — we make the record, we cannot promise how it is received.",
  },
  {
    q: "How do I cancel?",
    a: "From the billing portal, in one click, and Pro stays active until the end of the period you already paid for. You can also delete the whole account from Settings, which removes every entry immediately and for good.",
  },
];

export default async function LandingPage() {
  const headerList = await headers();
  const price = priceFor(headerList.get("x-vercel-ip-country"));

  /*
    The landing does not read the session.
    
    It used to, only to relabel the call to action for someone already signed
    in — which cost a database round trip on the one page that has to be fast
    for people who have no account at all. The sign-in screen already redirects
    an authenticated visitor to their docket, so the plain link reaches the same
    place with one hop that nobody sees, and the page stops depending on who is
    asking.
  */

  /**
   * SoftwareApplication, with no aggregateRating. The brief is explicit: a
   * rating goes in only when real ratings exist. Inventing one to win a
   * rich-result star is the kind of thing that gets a site delisted, and it
   * would be a lie on the first page a stranger sees.
   */
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Docket",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: DESCRIPTION,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "EUR",
      description: "Unlimited applications, stack detection, board and calendar.",
    },
  };

  return (
    <>
      <Track event={EVENTS.landingView} />
      <script
        type="application/ld+json"
        // The payload is a literal defined above; nothing here comes from input.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* ── hero ─────────────────────────────────────────────────────────── */}
      {/*
        The headline arrives line by line and stops; the register beside it
        then plays its one sequence. Nothing else on the page moves until it is
        scrolled to.
      */}
      <section className="flex flex-col gap-12 pt-2 pb-16 lg:gap-14 lg:pt-6 lg:pb-24">
        <div className="flex flex-col gap-6">
          <p className="eyebrow landing-after text-stamp">Personal register · Nº 001</p>
          <h1 className="landing-title">
            <span className="landing-line">
              <span style={{ "--d": "60ms" } as React.CSSProperties}>Every application</span>
            </span>
            <span className="landing-line">
              <span style={{ "--d": "150ms" } as React.CSSProperties}>
                you send, on the <span className="text-stamp">record.</span>
              </span>
            </span>
          </h1>
        </div>

        <div className="grid items-start gap-12 lg:grid-cols-[0.82fr_1.18fr] lg:gap-16">
          <div className="flex flex-col gap-7 lg:pt-14">
            <p
              className="landing-after max-w-[42ch] text-md text-muted"
              style={{ "--d": "360ms" } as React.CSSProperties}
            >
              <b className="font-semibold text-ink">Drop the job link. We track the rest.</b> Every
              application gets its own number, date, time — and the tech stack, tagged
              automatically. No spreadsheets, no manual work. Just a simple list of everywhere
              you&rsquo;ve applied.
            </p>

            <div
              className="landing-after flex flex-wrap items-center gap-x-5 gap-y-3"
              style={{ "--d": "440ms" } as React.CSSProperties}
            >
              <Link href="/sign-in" className="btn no-underline">
                {CTA}
              </Link>
              <span className="font-mono text-xs text-muted">
                Free forever for the register itself.
              </span>
            </div>
          </div>

          <div
            className="landing-after min-w-0 pb-8"
            style={{ "--d": "300ms" } as React.CSSProperties}
          >
            <RegisterDemo />
          </div>
        </div>
      </section>

      <div className="ledger mb-4">
        {[
          ["Numbered", "Every entry takes the next number"],
          ["Stamped", "Local date and time, never editable"],
          ["Tagged", "About a hundred technologies recognised"],
          ["Yours", "CSV and JSON export on every plan"],
        ].map(([title, body]) => (
          <div key={title}>
            <p className="eyebrow text-stamp">{title}</p>
            <p className="mt-1.5 text-sm text-muted">{body}</p>
          </div>
        ))}
      </div>

      {/* ── how it works ─────────────────────────────────────────────────── */}
      <Reveal className="reveal--stagger">
        <section className="py-20 lg:py-28">
          <div className="reveal-item mb-12 grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
            <div>
              <p className="eyebrow mb-3 text-stamp">How it works</p>
              <h2 className="display-2">Three steps, in this order</h2>
            </div>
            <p className="max-w-[46ch] text-md text-muted lg:justify-self-end">
              From the tab you already have open to a numbered line in your register. Nothing in
              between gets typed twice.
            </p>
          </div>

          <ol className="m-0 list-none border-b border-rule p-0">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="clause reveal-item"
                style={{ "--d": `${[80, 180, 260][index]}ms` } as React.CSSProperties}
              >
                <span aria-hidden="true" className="clause-no">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="flex max-w-[52ch] flex-col gap-2">
                  <h3 className="text-xl font-bold tracking-[-0.02em]">{step.title}</h3>
                  <p className="text-md text-muted">{step.body}</p>
                </div>
                <div className="rounded-[3px] border border-rule bg-card p-4 shadow-paper">
                  <StepArt step={step.art} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      </Reveal>

      {/* ── try it ───────────────────────────────────────────────────────── */}
      {/*
        The detector gets a band of its own: it is the product running in the
        visitor's tab, and it deserves more than a corner of the hero.
      */}
      <Reveal>
        <section className="band-bleed border-y border-rule bg-folder py-20 lg:py-24">
          <div className="mx-auto grid max-w-[1080px] gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
            <div className="flex flex-col gap-4">
              <p className="eyebrow text-stamp">Try it here</p>
              <h2 className="display-2">Paste any job ad.</h2>
              <p className="max-w-[40ch] text-md text-muted">
                The same detector the app uses, running in this tab. Edit the sample or paste a real
                ad — nothing you type here is sent anywhere.
              </p>
            </div>
            <div className="rounded-[4px] border border-rule bg-sheet p-5 shadow-paper sm:p-6">
              <HeroDetector />
            </div>
          </div>
        </section>
      </Reveal>

      {/* ── what you see ─────────────────────────────────────────────────── */}
      <Reveal className="reveal--stagger">
        <section className="py-20 lg:py-28">
          <div className="reveal-item mb-12 max-w-[60ch]">
            <p className="eyebrow mb-3 text-stamp">What you get to see</p>
            <h2 className="display-2">The register, and the shape of the search</h2>
            <p className="mt-4 text-md text-muted">
              Direct captures of the app. Nothing staged, nothing angled — the entries below are
              illustrative, the interface is exactly what you get.
            </p>
          </div>

          {/* Two sheets of unequal width, the second laid over the corner of the
              first, so the pair reads as documents on a desk rather than a
              gallery grid. */}
          <div className="flex flex-col gap-10 lg:gap-0">
            {SHOTS.map((shot, index) => (
              <figure
                key={shot.src}
                className={`m-0 flex flex-col gap-3 ${
                  index === 0 ? "lg:w-[76%]" : "relative z-10 lg:-mt-36 lg:ml-auto lg:w-[60%]"
                }`}
              >
                {/*
                  A light screenshot on a dark page glows. <picture> swaps it
                  natively — no JavaScript, no layout shift, and the browser only
                  downloads the one it needs.
                */}
                <div
                  className="reveal-clip overflow-hidden rounded-[3px] border border-rule bg-sheet shadow-[var(--paper-shadow),var(--elevation-3)]"
                  style={{ "--d": `${index * 160}ms` } as React.CSSProperties}
                >
                  <picture>
                    <source srcSet={shot.dark} media="(prefers-color-scheme: dark)" />
                    <img
                      src={shot.src}
                      alt={shot.alt}
                      width={1180}
                      height={shot.height}
                      loading="lazy"
                      decoding="async"
                      className="block w-full"
                    />
                  </picture>
                </div>
                <figcaption className="flex gap-3 font-mono text-xs text-muted">
                  <span className="text-stamp">Fig. {index + 1}</span>
                  {shot.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      </Reveal>

      {/* ── privacy ──────────────────────────────────────────────────────── */}
      <Reveal className="reveal--stagger">
        <section className="grid gap-10 border-t-2 border-ink py-20 lg:grid-cols-[1fr_1.1fr] lg:gap-16 lg:py-28">
          <div className="reveal-item lg:sticky lg:top-10 lg:self-start">
            <p className="eyebrow mb-3 text-stamp">Your data</p>
            <h2 className="text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.95] font-extrabold tracking-[-0.045em]">
              The record is yours.
            </h2>
          </div>
          <ol className="m-0 list-none p-0">
            {[
              ["Export any time", "CSV and complete JSON, on every plan, without asking anyone."],
              [
                "Delete in one click",
                "Account deletion removes every entry, tag and event immediately.",
              ],
              ["Never sold", "No data brokers, no ad networks, no training sets."],
              [
                "Never sent to recruiters",
                "Nobody sees your register but you. There is no other side to this product.",
              ],
            ].map(([title, body], index) => (
              <li
                key={title}
                className="reveal-item grid grid-cols-[3rem_1fr] gap-2 border-t border-rule py-5 last:border-b"
                style={{ "--d": `${[60, 130, 190, 240][index]}ms` } as React.CSSProperties}
              >
                <span className="font-mono text-xs text-stamp">§ {index + 1}</span>
                <div>
                  <h3 className="text-lg font-semibold tracking-[-0.01em]">{title}</h3>
                  <p className="mt-1 text-sm text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </Reveal>

      {/* ── pricing ──────────────────────────────────────────────────────── */}
      <Reveal className="reveal--stagger">
        <section className="border-t border-rule py-20 lg:py-28">
          <Track event={EVENTS.pricingView} on="visible" />
          <div className="reveal-item mb-12">
            <p className="eyebrow mb-3 text-stamp">Pricing</p>
            <h2 className="display-2">Two plans</h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div
              className="reveal-item flex flex-col gap-5 rounded-[4px] border border-rule bg-card p-7 shadow-paper"
              style={{ "--d": "80ms" } as React.CSSProperties}
            >
              <div>
                <p className="eyebrow text-muted">Free</p>
                <p className="mt-3 font-mono text-5xl font-bold tracking-[-0.04em]">
                  {price.currency}0
                </p>
              </div>
              <ul className="flex list-none flex-col gap-0 border-t border-rule p-0 text-sm text-muted">
                {[
                  "Unlimited applications — the register is never capped",
                  "The full stack detector",
                  "One board, three stages",
                  "CSV and JSON export",
                  "Interview calendar with subscribable feed",
                ].map((item) => (
                  <li key={item} className="border-b border-rule py-2.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="reveal-item relative flex flex-col gap-5 rounded-[4px] border border-stamp bg-sheet p-7 shadow-[var(--paper-shadow),var(--elevation-3)]"
              style={{ "--d": "170ms" } as React.CSSProperties}
            >
              <div>
                <p className="eyebrow text-stamp">Pro</p>
                <p className="mt-3 font-mono text-5xl font-bold tracking-[-0.04em]">
                  {price.currency}
                  {price.monthly}
                  <span className="text-base font-normal tracking-normal text-muted"> / month</span>
                </p>
                <p className="mt-1 font-mono text-xs text-muted">
                  or {price.currency}
                  {price.yearly} a year
                </p>
              </div>
              <ul className="flex list-none flex-col gap-0 border-t border-rule p-0 text-sm text-muted">
                {[
                  "Unlimited, custom funnel stages",
                  "Follow-up reminders by email",
                  "Response rate by stack, country and source",
                  "Attachments — the CV version you actually sent",
                  "Multiple boards, and a PDF report",
                ].map((item) => (
                  <li key={item} className="border-b border-rule py-2.5">
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-auto font-mono text-xs text-stamp">
                7 days of Pro, no card asked for.
              </p>
            </div>
          </div>

          {price.adjustedFor && (
            <p className="mt-6 font-mono text-xs text-muted">
              Price adjusted for {price.adjustedFor}. Same product, same features.
            </p>
          )}
          <p className="mt-2 max-w-[62ch] font-mono text-xs text-muted">
            Pro is not on sale yet — checkout is still being built. Everything listed under Free
            works today.
          </p>
        </section>
      </Reveal>

      {/* ── faq ──────────────────────────────────────────────────────────── */}
      <Reveal>
        <section className="grid gap-10 border-t border-rule py-20 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:py-28">
          <div>
            <p className="eyebrow mb-3 text-stamp">Questions</p>
            <h2 className="display-2">The ones worth answering first</h2>
          </div>

          <div className="flex flex-col border-t border-rule">
            {FAQ.map((item) => (
              <details key={item.q} className="border-b border-rule">
                <summary className="flex cursor-pointer list-none items-start gap-3 py-5 text-md font-semibold marker:content-none [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="faq-mark">
                    +
                  </span>
                  {item.q}
                </summary>
                <p className="faq-answer -mt-1 max-w-[62ch] pb-6 pl-[34px] text-sm text-muted">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </Reveal>

      {/* ── close ────────────────────────────────────────────────────────── */}
      {/* The last thing on the page is the first thing in the product: the
          stamp, at the size it never gets inside the app. */}
      <Reveal>
        <section className="band-bleed relative overflow-hidden border-y border-rule bg-folder py-20 lg:py-28">
          <div className="mx-auto flex max-w-[1080px] flex-col items-start gap-10 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-6">
              <h2 className="text-[clamp(2.75rem,7vw,5.5rem)] leading-[0.92] font-extrabold tracking-[-0.05em]">
                Open your
                <br />
                register.
              </h2>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Link href="/sign-in" className="btn no-underline">
                  {CTA}
                </Link>
                <span className="font-mono text-xs text-muted">
                  Free forever for the register itself.
                </span>
              </div>
            </div>
            <div aria-hidden="true" className="-rotate-[8deg] self-center md:mr-6">
              <Stamp
                at={new Date("2026-08-16T23:41:00Z")}
                timezone="UTC"
                status="Applied"
                size={220}
              />
            </div>
          </div>
        </section>
      </Reveal>
    </>
  );
}
