import type { Metadata } from "next";
import Link from "next/link";

import { SectionHeader } from "@/components/SectionHeader";
import { ImportForm } from "@/components/docket/ImportForm";

export const metadata: Metadata = { title: "Import" };

export default function ImportPage() {
  return (
    <>
      <SectionHeader section="import" />

      <div className="mt-6 flex flex-wrap items-start gap-6">
        <ImportForm />

        <section className="ana-panel flex-[1_1_300px] text-sm leading-[1.8]">
          <h2 className="ana-h2">What we read</h2>
          <ul className="list-none">
            <li>
              <b>company / empresa</b> and <b>position / posição</b>, required
            </li>
            <li>site, url · city / cidade · country / país · notes / observações</li>
            <li>tags, stacks, stack: an array, or a list separated by · ; |</li>
            <li>createdAt / criadoEm / data da aplicação: ISO or dd/mm/yyyy HH:MM</li>
            <li>The prototype&rsquo;s single &ldquo;País/Cidade&rdquo; column is split for you.</li>
            <li>No tags but a job description? The detector runs over it again.</li>
          </ul>
          <p className="mt-3">
            Rows we cannot read are listed back to you with the line number. Nothing is silently
            dropped.
          </p>
          <p className="mt-3">
            <Link href="/applications">See your applications</Link>
          </p>
        </section>
      </div>
    </>
  );
}
