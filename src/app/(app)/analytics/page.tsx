import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";

import { SectionHeader } from "@/components/SectionHeader";
import { ProNotice } from "@/components/billing/ProNotice";
import { ApplicationsMap } from "@/components/analytics/ApplicationsMap";
import { RateTable } from "@/components/analytics/RateTable";
import { FindingsSkeleton } from "@/components/Skeleton";
import { canUseAnalytics } from "@/server/billing/limits";
import { requireScope } from "@/server/auth/session";
import {
  getFunnel,
  getPlaces,
  getRateByCountry,
  getRateByTag,
  getSummary,
  type Place,
  type RateRow,
  type Summary,
} from "@/server/db/queries/analytics";

export const metadata: Metadata = { title: "Analytics" };

/**
 * A figure that carries its own caveat. Null reads as "—", never as zero: with
 * nothing sent yet, "0% response rate" is a claim the data does not support.
 * The first figure is the one the page is about, so it is set four times larger.
 */
function Figure({
  value,
  label,
  hint,
  lead,
}: {
  value: string;
  label: string;
  hint?: string;
  lead?: boolean;
}) {
  return (
    <div className="ana-figure" data-lead={lead || undefined}>
      <b className="ana-figure-value">{value}</b>
      <span className="ana-figure-label">{label}</span>
      {hint && <span className="ana-figure-hint">{hint}</span>}
    </div>
  );
}

type Report =
  | { allowed: false }
  | {
      allowed: true;
      summary: Summary;
      byTag: RateRow[];
      byCountry: RateRow[];
      funnel: Array<{ stage: string; n: number }>;
      places: Place[];
    };

async function Findings({ report }: { report: Promise<Report> }) {
  const data = await report;

  if (!data.allowed) {
    return (
      <div className="mt-6">
        <ProNotice limit="analytics" title="Response rates are a Pro feature">
          <p>
            The register keeps counting either way — every entry, stage change and interview is
            still recorded. What is behind Pro is the reading of it: response rate by technology, by
            country, and the time from stamp to first answer.
          </p>
        </ProNotice>
      </div>
    );
  }

  const { summary, byTag, byCountry, funnel, places } = data;

  if (summary.total === 0) {
    return (
      <div className="panel panel-pad mt-6 text-center">
        <p className="eyebrow mb-2.5 text-stamp">Nothing to measure</p>
        <p className="text-base text-muted">
          Rates need a denominator.{" "}
          <Link href="/docket/new" className="border-b border-stamp text-ink">
            Stamp an application
          </Link>{" "}
          and this page starts filling in.
        </p>
      </div>
    );
  }

  const busiest = Math.max(1, ...funnel.map((step) => step.n));

  return (
    <div className="mt-6 flex flex-col gap-6">
      <section className="ana-panel ana-figures">
        <Figure
          lead
          value={summary.rate === null ? "—" : `${Math.round(summary.rate * 100)}%`}
          label="Response rate"
          hint={`${summary.responded} of ${summary.total} answered`}
        />
        <Figure
          value={summary.medianDaysToResponse === null ? "—" : `${summary.medianDaysToResponse}d`}
          label="Median wait"
          hint="Until the first reply, for the ones that replied"
        />
        <Figure value={String(summary.stillWaiting)} label="Still waiting" hint="No reply yet" />
        <Figure value={String(summary.interviewsScheduled)} label="Interviews booked" />
      </section>

      <section className="ana-panel">
        <h2 className="ana-h2">Where they sit</h2>
        <dl className="ana-rows">
          {funnel.map((step) => (
            <div key={step.stage} className="ana-row">
              <dt>{step.stage}</dt>
              <dd className="ana-track" aria-hidden="true">
                <i style={{ width: `${(step.n / busiest) * 100}%` }} />
              </dd>
              <dd className="ana-n">{step.n}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/*
        The map before the tables, because it answers the question the tables
        cannot: not how many, but where — and whether the shape of that is what
        anyone intended.
      */}
      <section className="ana-panel">
        <h2 className="ana-h2">Where you applied</h2>
        <ApplicationsMap places={places} />
      </section>

      <div className="flex flex-wrap gap-6">
        <RateTable caption="By stack" unit="Technology" rows={byTag} />
        <RateTable caption="By country" unit="Country" rows={byCountry} />
      </div>

      <p className="max-w-[64ch] text-[13px] leading-relaxed text-muted">
        Response rate by source of the ad is not here yet — the register does not record where you
        found the posting. Small groups can swing a lot, so read each rate with its count.
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  /**
   * The plan is checked before the queries run: the numbers are the feature, so
   * computing them and then declining to show them would be the wrong order.
   * What the check no longer decides is the heading — a page whose title waits
   * on a database read has nothing to put on screen while it waits.
   */
  const report: Promise<Report> = requireScope().then(async (scope) => {
    const verdict = await canUseAnalytics(scope);
    if (!verdict.allowed) return { allowed: false };

    const [summary, byTag, byCountry, funnel, places] = await Promise.all([
      getSummary(scope),
      getRateByTag(scope),
      getRateByCountry(scope),
      getFunnel(scope),
      getPlaces(scope),
    ]);

    return { allowed: true, summary, byTag, byCountry, funnel, places };
  });

  return (
    <>
      <SectionHeader section="analytics" />

      <Suspense fallback={<FindingsSkeleton />}>
        <Findings report={report} />
      </Suspense>
    </>
  );
}
