import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";

import { SectionHeader } from "@/components/SectionHeader";
import { RejectionsTable } from "@/components/archive/RejectionsTable";
import { Bar, FiguresSkeleton, Placeholder } from "@/components/Skeleton";
import { doorRate } from "@/lib/rejection";
import { archiveQuerySchema } from "@/lib/validation/rejection";
import { requireScope } from "@/server/auth/session";
import {
  getRejectionCounts,
  listRejections,
  type Rejection,
  type RejectionCounts,
} from "@/server/db/queries/rejections";

export const metadata: Metadata = { title: "Archive" };

/** The three counts as one sentence, the way the prototype reads them. */
async function Figures({ counts }: { counts: Promise<RejectionCounts> }) {
  const filed = await counts;

  return (
    <p className="arc-figures">
      <b>{filed.total}</b> filed, {filed.beforeAnyInterview} before any interview, {filed.thisMonth}{" "}
      this month
    </p>
  );
}

/**
 * The reading of those numbers. It has no fallback shape on purpose: on an
 * empty archive there is nothing to say and the line never appears, so a
 * skeleton here would promise a sentence that may not exist.
 */
async function DoorRate({ counts }: { counts: Promise<RejectionCounts> }) {
  const filed = await counts;
  const atTheDoor = doorRate(filed.total, filed.beforeAnyInterview);
  if (atTheDoor === null) return null;

  return (
    <p className="mt-5 max-w-[60ch] text-[15px] leading-relaxed">
      <b>{atTheDoor}%</b> of the refusals came before a single interview was booked
      {atTheDoor >= 50
        ? " — that is a screening problem, not a volume problem."
        : " — most of these got as far as a conversation."}
    </p>
  );
}

async function Filed({
  rejections,
  counts,
}: {
  rejections: Promise<Rejection[]>;
  counts: Promise<RejectionCounts>;
}) {
  const [rows, filed] = await Promise.all([rejections, counts]);

  if (rows.length > 0) return <RejectionsTable rejections={rows} />;

  return (
    <div className="rounded-xl border-2 border-dashed border-rule px-6 py-10 text-center">
      <p className="text-base">
        {filed.total === 0 ? (
          <>
            Nothing has been refused yet. When it happens, file it from the{" "}
            <Link href="/applications" className="border-b border-stamp text-ink">
              register
            </Link>{" "}
            or drop the card in the last column of the board, and it will be kept here.
          </>
        ) : (
          "No filed application matches that search."
        )}
      </p>
    </div>
  );
}

/**
 * Where the refusals are kept.
 *
 * The register is what is still in play, so a company that has said no leaves
 * it — but it does not leave the docket. The entry keeps its number, its stamp
 * and its history here, and one click puts it back if the answer changes.
 *
 * The figure worth reading is not the total. It is how many of them never
 * reached an interview: applications dying at the door and applications dying
 * after someone has met you are two different problems, and only one of them is
 * fixed by sending more.
 */
export default async function ArchivePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const query = archiveQuerySchema.parse({ q: typeof raw.q === "string" ? raw.q : undefined });

  const counts = requireScope().then(getRejectionCounts);
  const rejections = requireScope().then((scope) => listRejections(scope, { search: query.q }));

  return (
    <>
      <SectionHeader
        section="archive"
        aside={
          <div>
            <Suspense fallback={<FiguresSkeleton count={1} label="the counters" />}>
              <Figures counts={counts} />
            </Suspense>
          </div>
        }
      />

      <Suspense fallback={null}>
        <DoorRate counts={counts} />
      </Suspense>

      <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
        <form
          method="get"
          action="/archive"
          role="search"
          className="flex min-w-0 flex-[0_1_420px]"
          suppressHydrationWarning
        >
          <input
            type="search"
            name="q"
            defaultValue={query.q}
            className="reg-search"
            placeholder="Search company, position, stack or city"
            aria-label="Search the archive"
            suppressHydrationWarning
          />
        </form>
        <Link href="/applications" className="link-quiet">
          Back to the register
        </Link>
      </div>

      <Suspense
        fallback={
          <Placeholder label="the archive" className="flex flex-col gap-3">
            <Bar className="h-28 w-full" />
            <Bar className="h-28 w-full" />
            <Bar className="h-28 w-full" />
          </Placeholder>
        }
      >
        <Filed rejections={rejections} counts={counts} />
      </Suspense>
    </>
  );
}
