import Link from "next/link";

import type { Entry } from "@/server/db/queries/applications";
import { protocolNumber } from "@/lib/format";
import { CompanyLogo } from "./CompanyLogo";
import { Stamp } from "./Stamp";

/**
 * One line of the register, read left to right the way the paper version is:
 * the number, who, where, how far it got, and the stamp that proves when.
 *
 * The whole row is the link to the entry. Anything done *to* an entry — correct
 * it, file it, delete it — lives on the entry's own page, so a row is never a
 * cluster of small targets competing with the one thing people click.
 */
export function RegisterRow({ entry }: { entry: Entry }) {
  const filed = entry.rejectedAt != null;
  const place = [entry.city, entry.country].filter(Boolean).join(", ");

  return (
    <Link href={`/applications/${entry.id}`} className="reg-row">
      <span className="reg-no">{protocolNumber(entry.protocolNumber)}</span>
      <span className="reg-who">
        <CompanyLogo company={entry.company} website={entry.website} />
        <span className="min-w-0">
          <b className="reg-company">{entry.company}</b>
          <span className="reg-role">{entry.position}</span>
        </span>
      </span>
      <span className="reg-place">{place || "—"}</span>
      <span className="reg-stage" data-filed={filed || undefined}>
        {filed ? "Filed" : (entry.stage ?? "—")}
      </span>
      <span className="reg-stamp">
        <Stamp
          at={entry.createdAt}
          timezone={entry.timezone}
          status={entry.stage}
          rejected={filed}
          size={88}
        />
      </span>
    </Link>
  );
}
