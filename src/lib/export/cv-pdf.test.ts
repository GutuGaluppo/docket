import { extractLinks, extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { resumeSchema } from "@/lib/resume/schema";
import { resumeElements } from "@/lib/resume/target";
import { sampleResume } from "@/test/resume";

import { cvPdfFilename, cvToPdf } from "./cv-pdf";

async function read(resume = sampleResume()) {
  const bytes = cvToPdf(resume);
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages = await extractText(pdf, { mergePages: false });
  const links = await extractLinks(pdf);
  return {
    bytes,
    pageCount: pdf.numPages,
    pages: pages.text as string[],
    text: (pages.text as string[]).join("\n"),
    links: links.links,
  };
}

const flat = (value: string) => value.replace(/\s+/g, " ").trim();

describe("the CV as a PDF", () => {
  it("is a real PDF with extractable text, not a picture of text", async () => {
    const { bytes, text } = await read();
    expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(text.length).toBeGreaterThan(200);
    expect(flat(text)).toContain("Ana Ribeiro");
  });

  it("prints every bullet, skill and entry the CV has, word for word", async () => {
    const resume = sampleResume();
    const { text } = await read(resume);
    const haystack = flat(text);

    for (const element of resumeElements(resume)) {
      if (element.target.fieldId !== "bullets" || !element.target.itemId) continue;
      expect(haystack).toContain(flat(element.text).slice(0, 40));
    }
    for (const group of resume.skills) {
      for (const skill of group.skills) expect(haystack).toContain(skill);
    }
    for (const entry of resume.experience) {
      expect(haystack).toContain(entry.company);
      expect(haystack).toContain(entry.role);
    }
    expect(haystack).toContain("Universidade de Lisboa");
  });

  it("adds nothing the CV did not say", async () => {
    const { text } = await read();
    expect(text).not.toMatch(/\b(expert|senior|proficient|results-driven|passionate)\b/i);
  });

  it("reads in the order of the document, section by section", async () => {
    const { text } = await read();
    const order = ["SUMMARY", "EXPERIENCE", "EDUCATION", "SKILLS", "LANGUAGES"].map((heading) =>
      text.indexOf(heading),
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("writes the email as a clickable link and nothing unsafe", async () => {
    const resume = resumeSchema.parse({
      ...sampleResume(),
      personal: {
        ...sampleResume().personal,
        links: ["github.com/ana", "javascript:alert(1)", "https://ana.dev/"],
      },
    });
    const { links, bytes } = await read(resume);
    expect(links).toContain("mailto:ana@example.com");
    expect(links).toContain("https://github.com/ana");
    expect(links).toContain("https://ana.dev/");
    expect(links.some((l) => l.startsWith("javascript:"))).toBe(false);
    // The words are printed, because the CV said them; they are never a link.
    expect(Buffer.from(bytes).toString("latin1")).not.toMatch(/\/URI \(javascript:/i);
  });

  it("declares its language and carries a title", async () => {
    const { bytes } = await read();
    const file = Buffer.from(bytes).toString("latin1");
    expect(file).toContain("/Lang (en)");
    expect(file).toContain("Ana Ribeiro");
  });

  it("handles accents and keeps parentheses from breaking the file", async () => {
    const resume = resumeSchema.parse({
      ...sampleResume(),
      personal: { ...sampleResume().personal, fullName: "João Gonçalves (Jo)" },
    });
    const { text } = await read(resume);
    expect(flat(text)).toContain("João Gonçalves (Jo)");
  });

  it("flows onto more pages instead of cutting content, and numbers them", async () => {
    const long = sampleResume();
    long.experience = Array.from({ length: 12 }, (_, i) => ({
      id: `exp-${i}`,
      company: `Company ${i}`,
      role: `Role ${i}`,
      startDate: "2020",
      endDate: "2021",
      current: false,
      location: "",
      bullets: Array.from({ length: 6 }, (_, j) => ({
        id: `b-${i}-${j}`,
        text: `Delivered item ${i}.${j} for the team, with enough words that the line has to wrap onto a second line of the page.`,
      })),
    }));
    const { pageCount, text, pages } = await read(long);
    expect(pageCount).toBeGreaterThan(1);
    expect(text).toContain("Delivered item 11.5");
    expect(flat(pages[0]!)).toContain(`1 / ${pageCount}`);
  });

  it("never leaves a section heading alone at the bottom of a page", async () => {
    const long = sampleResume();
    for (let fill = 0; fill < 40; fill++) {
      long.experience[0]!.bullets = Array.from({ length: fill }, (_, j) => ({
        id: `f-${j}`,
        text: "Short filler line to push the layout to a page boundary.",
      }));
      const { pages } = await read(long);
      for (const page of pages.slice(0, -1)) {
        const lines = page
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        const last = lines.filter((l) => !/^\d+ \/ \d+$/.test(l)).pop() ?? "";
        expect(["SUMMARY", "EXPERIENCE", "EDUCATION", "SKILLS", "LANGUAGES"]).not.toContain(last);
      }
    }
  });

  it("prints a CV with nothing in it without failing", async () => {
    const { pageCount } = await read(resumeSchema.parse({}));
    expect(pageCount).toBe(1);
  });

  it("names the file after the person, safely", () => {
    expect(cvPdfFilename(sampleResume())).toBe("Ana-Ribeiro-cv.pdf");
    const odd = resumeSchema.parse({ personal: { fullName: '../../"Évil"; rm -rf' } });
    expect(cvPdfFilename(odd)).toMatch(/^[A-Za-z0-9-]+-cv\.pdf$/);
    expect(cvPdfFilename(resumeSchema.parse({}))).toBe("cv-cv.pdf");
  });
});
