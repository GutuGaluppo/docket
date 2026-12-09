import Link from "next/link";

import type { Rejection } from "@/server/db/queries/rejections";
import { answerDelay, howFarItGot } from "@/lib/rejection";
import { protocolNumber } from "@/lib/format";
import { CompanyLogo } from "@/components/docket/CompanyLogo";
import { DeleteEntryButton } from "@/components/docket/DeleteEntryButton";
import { Stamp } from "@/components/docket/Stamp";
import { ReopenButton } from "./ReopenButton";

/**
 * The archive reads like the register, with two things the register has no use
 * for: how far the application got, and when the answer came. Each refusal is
 * a card rather than a table row so that what the company said sits under it,
 * in its own words, instead of in a row of its own. Sorting is not offered — an
 * archive has one useful order, most recent refusal first.
 */
export function RejectionsTable({ rejections }: { rejections: readonly Rejection[] }) {
  return (
    <div className="flex flex-col gap-3">
      {rejections.map((rejection) => {
        const label = `${rejection.company} — ${rejection.position}`;
        const place = [rejection.city, rejection.country].filter(Boolean).join(", ");

        return (
          <article key={rejection.id} className="arc-row">
            <div className="arc-main">
              <span className="reg-no">{protocolNumber(rejection.protocolNumber)}</span>

              <span className="arc-who">
                <CompanyLogo company={rejection.company} website={rejection.website} />
                <span className="min-w-0">
                  <Link href={`/applications/${rejection.id}`} className="arc-company">
                    {rejection.company}
                  </Link>
                  <span className="arc-role">
                    {rejection.position}
                    {place ? ` · ${place}` : ""}
                  </span>
                  {rejection.tags.length > 0 && (
                    <span className="arc-tags">{rejection.tags.slice(0, 4).join(" · ")}</span>
                  )}
                </span>
              </span>

              <span className="arc-reached">
                <b>{rejection.rejectedAtStage ?? "—"}</b>
                {howFarItGot(rejection.interviewCount)}
              </span>

              <span className="arc-stamp">
                <Stamp
                  at={rejection.rejectedAt}
                  timezone={rejection.timezone}
                  status={rejection.rejectedAtStage}
                  rejected
                  size={96}
                />
                <span className="arc-delay">
                  {answerDelay(rejection.createdAt, rejection.rejectedAt)}
                </span>
              </span>

              <span className="arc-actions">
                <Link href={`/applications/${rejection.id}/edit`} className="act act--small">
                  Edit
                </Link>
                <ReopenButton id={rejection.id} label={label} className="act act--small" />
                <DeleteEntryButton
                  id={rejection.id}
                  label={label}
                  className="act act--small act--danger"
                />
              </span>
            </div>

            {rejection.rejectionNote && (
              <p className="arc-note">
                <b>What they said.</b> {rejection.rejectionNote}
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}
