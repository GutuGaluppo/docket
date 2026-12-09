import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionHeader } from "@/components/SectionHeader";
import { StampForm } from "@/components/docket/StampForm";
import { Bar, Placeholder } from "@/components/Skeleton";
import { protocolNumber } from "@/lib/format";
import { requireScope } from "@/server/auth/session";
import { getNextProtocolNumber } from "@/server/db/queries/applications";

export const metadata: Metadata = { title: "New entry" };

async function NextNumber({ next }: { next: Promise<number> }) {
  return <>Nº {protocolNumber(await next)}</>;
}

/**
 * Stamping, on a page of its own.
 *
 * The form used to sit on top of the register, which meant the two things a
 * person comes here to do — add one application and read the fifty already
 * recorded — were competing for the same screen, and the form won by being at
 * the top. Separated, each one gets the width it needs, and the form gets to
 * end where it should: on the entry it just created.
 *
 * Beside the form sits the one fact that cannot be changed afterwards, said
 * before the button that makes it true.
 */
export default function NewEntryPage() {
  const next = requireScope().then(getNextProtocolNumber);

  return (
    <>
      <SectionHeader section="new" />
      <div className="new-grid">
        <StampForm />
        <aside className="new-next">
          <b>
            The next stamp is{" "}
            <Suspense
              fallback={
                <Placeholder label="the next number" className="inline-block align-middle">
                  <Bar className="h-4 w-14" />
                </Placeholder>
              }
            >
              <NextNumber next={next} />
            </Suspense>
          </b>
          <span>
            It is pressed when you stamp. The number and the time cannot be edited afterwards.
          </span>
        </aside>
      </div>
    </>
  );
}
