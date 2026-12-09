import { RELIABLE_SAMPLE, type RateRow } from "@/server/db/queries/analytics";

const pct = (value: number) => `${Math.round(value * 100)}%`;

/**
 * A ranked list, with the bar drawn inside each row rather than beside it.
 *
 * One measure, one hue — the stamp violet. A categorical palette would be wrong
 * here (there are no categories to tell apart, only magnitudes) and would put a
 * second loud element next to the stamp.
 *
 * The count travels with every row and rows below a reliable sample are dimmed
 * rather than hidden: one application answered once is 100%, and a list that
 * hides the denominator invites exactly that misreading.
 */
export function RateTable({
  caption,
  unit,
  rows,
}: {
  caption: string;
  unit: string;
  rows: readonly RateRow[];
}) {
  return (
    <section className="ana-panel flex-[1_1_380px]">
      <h2 className="ana-h2">{caption}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing to measure yet.</p>
      ) : (
        <>
          <dl className="ana-rows" aria-label={`Response rate and applications per ${unit}`}>
            {rows.map((row) => {
              const thin = row.total < RELIABLE_SAMPLE;
              return (
                <div key={row.label} className="ana-row" data-thin={thin || undefined}>
                  <dt>{row.label}</dt>
                  <dd className="ana-track" aria-hidden="true">
                    <i style={{ width: `${Math.max(row.rate * 100, row.rate > 0 ? 3 : 0)}%` }} />
                  </dd>
                  <dd className="ana-n">
                    {pct(row.rate)}{" "}
                    <span className="ana-of">
                      {row.responded}/{row.total}
                      {thin ? " thin" : ""}
                    </span>
                  </dd>
                </div>
              );
            })}
          </dl>
          <p className="mt-3 text-xs text-muted">
            Rows marked thin have fewer than {RELIABLE_SAMPLE} applications. Read them as anecdote,
            not rate.
          </p>
        </>
      )}
    </section>
  );
}
