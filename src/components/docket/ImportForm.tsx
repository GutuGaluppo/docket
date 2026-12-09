"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { importEntries } from "@/server/actions/import";
import type { ImportResult } from "@/server/import/run";

export function ImportForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ImportResult | null>(null);

  return (
    <form
      suppressHydrationWarning
      className="ana-panel flex flex-[999_1_480px] flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const outcome = await importEntries(formData);
          setResult(outcome);
          if (outcome.ok) router.refresh();
        });
      }}
    >
      <label className="text-sm font-bold" htmlFor="file">
        File, .json or .csv, up to 2 MB
      </label>
      <input
        id="file"
        name="file"
        type="file"
        accept=".json,.csv,application/json,text/csv"
        required
        suppressHydrationWarning
        className="import-drop"
      />

      <div className="flex flex-wrap items-center gap-3" suppressHydrationWarning>
        <button
          type="submit"
          className="act act--solid"
          disabled={pending}
          suppressHydrationWarning
        >
          {pending ? "Reading…" : "Import"}
        </button>
        <span className="text-[13px] text-muted">
          Existing entries are kept. Imported ones continue the numbering.
        </span>
      </div>

      {result && (
        <div
          role="status"
          className="rounded-[10px] bg-raised px-[18px] py-3.5 text-sm leading-relaxed"
        >
          {result.ok ? (
            <>
              <p className="font-bold">
                {result.imported} {result.imported === 1 ? "entry" : "entries"} stamped into your
                docket.
              </p>
              {result.cvImported && (
                <p className="mt-2 text-muted">
                  The CV in the file was added to Your CVs as a new document. Nothing in it is
                  confirmed yet.
                </p>
              )}
              {result.skipped.length > 0 && (
                <ul className="mt-2 list-none text-muted">
                  {result.skipped.map((skip) => (
                    <li key={`${skip.line}-${skip.reason}`}>
                      line {skip.line}: {skip.reason} — skipped
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="font-semibold text-flag">{result.error}</p>
          )}
        </div>
      )}
    </form>
  );
}
