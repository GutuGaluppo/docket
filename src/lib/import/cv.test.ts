import { describe, expect, it } from "vitest";

import { sampleResume } from "@/test/resume";

import { cvFromExport } from "./cv";

const file = (cv: unknown) => JSON.stringify({ exportedAt: "2026-10-31", entries: [], cv });

describe("the CV in an export", () => {
  it("reads the document and names it as an import", () => {
    const found = cvFromExport(file({ title: "Mine", content: sampleResume() }));
    expect(found?.title).toBe("Mine (imported)");
    expect(found?.content.personal.fullName).toBe(sampleResume().personal.fullName);
  });

  it("brings back the words and nothing that vouches for them", () => {
    const found = cvFromExport(
      file({
        title: "Mine",
        content: sampleResume(),
        provenance: { "summary/text": { state: "user_confirmed" } },
        versions: [{ kind: "master" }],
      }),
    );
    expect(found).not.toBeNull();
    expect(Object.keys(found!)).toEqual(["title", "content"]);
  });

  it("is null for a file with no CV, a damaged CV or no JSON at all", () => {
    expect(cvFromExport(JSON.stringify({ entries: [] }))).toBeNull();
    expect(cvFromExport(file({ title: "x", content: { personal: 3 } }))).toBeNull();
    expect(cvFromExport("not json")).toBeNull();
    expect(cvFromExport("[]")).toBeNull();
  });

  it("falls back to a plain name when the title is missing", () => {
    expect(cvFromExport(file({ content: sampleResume() }))?.title).toBe("Imported CV");
  });
});
