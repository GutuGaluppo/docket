import type { Resume } from "@/lib/resume/schema";

import { buildPdf, isSafeUri, line, text, type PdfLink, type PdfPage } from "./pdf/writer";
import { encodeWinAnsi, measure, wrap, type Face } from "./pdf/text";

/**
 * The CV, printed.
 *
 * This is the document a person sends, so it is laid out for the readers that
 * receive it: one column, in reading order, in a standard font, with real text
 * rather than pictures of text. A recruiter's eye and an applicant tracking
 * system's parser want the same thing here, and a single column is what both
 * read correctly. No graphics, no icons, no tables, no text inside shapes.
 *
 * It prints what the CV says and nothing else. Nothing is reworded, completed,
 * reordered or dropped for space: a CV that runs to a third page runs to a
 * third page. A link is clickable only when it is an http, https or mailto
 * address.
 *
 * This is distinct from the register export in `pdf/index.ts`, which prints a
 * table of applications; they share the writer and nothing else.
 */

const PAGE = { width: 595, height: 842, margin: 54 };
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
const TOP = PAGE.height - PAGE.margin;
const BOTTOM = PAGE.margin + 14;

const SIZE = { name: 21, headline: 11, body: 9.5, small: 8.5, heading: 9.5 };
const LEAD = { body: 12.5, small: 11.5 };
const INK = 0.08;
const QUIET = 0.38;
const BULLET = encodeWinAnsi("•");
const INDENT = 12;

export type CvPdfOptions = { exportedAt?: Date };

class Sheet {
  readonly pages: Array<{ operators: string[]; links: PdfLink[] }> = [];
  private y = TOP;

  constructor() {
    this.addPage();
  }

  private addPage() {
    this.pages.push({ operators: [], links: [] });
    this.y = TOP;
  }

  private get page() {
    return this.pages[this.pages.length - 1]!;
  }

  /** Starts a new page unless `height` still fits above the bottom margin. */
  ensure(height: number) {
    if (this.y - height < BOTTOM) this.addPage();
  }

  gap(points: number) {
    this.y -= points;
  }

  /** One line of already-encoded text. Returns the width it took. */
  put(
    value: string,
    options: { x?: number; face?: Face; size?: number; gray?: number; spacing?: number } = {},
  ): number {
    const {
      x = PAGE.margin,
      face = "regular",
      size = SIZE.body,
      gray = INK,
      spacing = 0,
    } = options;
    this.page.operators.push(text(x, this.y, value, { face, size, gray, spacing }));
    return measure(value, face, size);
  }

  /** Text that is also a link, when the address is one that may be written. */
  putLink(value: string, uri: string, options: { x?: number; size?: number } = {}) {
    const { x = PAGE.margin, size = SIZE.body } = options;
    const width = this.put(value, { x, size });
    if (isSafeUri(uri)) {
      this.page.links.push({ x, y: this.y - 2, width, height: size + 3, uri });
      this.page.operators.push(
        line(x, this.y - 1.5, x + width, this.y - 1.5, { width: 0.4, gray: QUIET }),
      );
    }
  }

  advance(lead: number) {
    this.y -= lead;
  }

  rule() {
    this.page.operators.push(
      line(PAGE.margin, this.y, PAGE.width - PAGE.margin, this.y, { width: 0.5, gray: 0.6 }),
    );
  }

  /** Paragraph text wrapped to a width, line by line, breaking pages as needed. */
  paragraph(
    value: string,
    options: {
      x?: number;
      width?: number;
      face?: Face;
      size?: number;
      lead?: number;
      gray?: number;
    } = {},
  ) {
    const { x = PAGE.margin, width = CONTENT_WIDTH, face = "regular", size = SIZE.body } = options;
    const lead = options.lead ?? LEAD.body;
    for (const paragraph of value.split(/\n+/)) {
      if (!paragraph.trim()) continue;
      for (const wrapped of wrap(paragraph, face, size, width)) {
        this.ensure(lead);
        this.advance(lead);
        this.put(wrapped, { x, face, size, gray: options.gray });
      }
    }
  }

  bullet(value: string) {
    const lines = wrap(value, "regular", SIZE.body, CONTENT_WIDTH - INDENT);
    lines.forEach((wrapped, index) => {
      this.ensure(LEAD.body);
      this.advance(LEAD.body);
      if (index === 0) this.put(BULLET, { x: PAGE.margin + 2 });
      this.put(wrapped, { x: PAGE.margin + INDENT });
    });
  }
}

function section(sheet: Sheet, title: string) {
  // A heading is never the last thing on a page: it takes its first line with it.
  sheet.ensure(LEAD.body * 6 + 14);
  sheet.gap(14);
  sheet.advance(LEAD.body);
  sheet.put(encodeWinAnsi(title.toUpperCase()), { face: "bold", size: SIZE.heading, spacing: 0.8 });
  sheet.gap(4);
  sheet.rule();
}

function dateRange(start: string, end: string, current = false): string {
  const to = current ? "Present" : end;
  if (start && to) return `${start} – ${to}`;
  return start || to || "";
}

/** The title row of an entry: the bold part on the left, the dates on the right. */
function entryHead(sheet: Sheet, bold: string, rest: string, right: string) {
  sheet.ensure(LEAD.body * 3);
  sheet.gap(6);
  sheet.advance(LEAD.body);
  const rightEncoded = encodeWinAnsi(right);
  const rightWidth = rightEncoded ? measure(rightEncoded, "regular", SIZE.small) : 0;
  const room = CONTENT_WIDTH - rightWidth - (rightWidth ? 12 : 0);

  const boldLines = wrap(bold, "bold", SIZE.body, room, 1);
  const boldText = boldLines[0] ?? "";
  const used = boldText ? sheet.put(boldText, { face: "bold" }) : 0;
  if (rest) {
    const restRoom = room - used - 4;
    const restLines = restRoom > 40 ? wrap(rest, "regular", SIZE.body, restRoom, 1) : [];
    if (restLines[0]) sheet.put(restLines[0], { x: PAGE.margin + used + 4 });
  }
  if (rightEncoded) {
    sheet.put(rightEncoded, {
      x: PAGE.width - PAGE.margin - rightWidth,
      size: SIZE.small,
      gray: QUIET,
    });
  }
}

export function renderCvPages(resume: Resume): PdfPage[] {
  const sheet = new Sheet();
  const { personal } = resume;

  /* Header ------------------------------------------------------------------ */
  if (personal.fullName) {
    sheet.advance(SIZE.name);
    sheet.put(encodeWinAnsi(personal.fullName), { face: "bold", size: SIZE.name });
  }
  if (personal.headline) {
    sheet.advance(LEAD.body + 3);
    sheet.put(encodeWinAnsi(personal.headline), { size: SIZE.headline, gray: QUIET });
  }
  const contact = [personal.email, personal.phone, personal.location].filter(Boolean);
  if (contact.length > 0) {
    sheet.advance(LEAD.small + 3);
    let x = PAGE.margin;
    contact.forEach((item, index) => {
      const separator = index === 0 ? "" : "  ·  ";
      if (separator) x += sheet.put(encodeWinAnsi(separator), { x, size: SIZE.small, gray: QUIET });
      const encoded = encodeWinAnsi(item);
      if (item === personal.email) {
        sheet.putLink(encoded, `mailto:${item}`, { x, size: SIZE.small });
        x += measure(encoded, "regular", SIZE.small);
      } else {
        x += sheet.put(encoded, { x, size: SIZE.small });
      }
    });
  }
  if (personal.links.length > 0) {
    sheet.advance(LEAD.small);
    let x = PAGE.margin;
    personal.links.forEach((link, index) => {
      if (index > 0) x += sheet.put(encodeWinAnsi("  ·  "), { x, size: SIZE.small, gray: QUIET });
      const label = encodeWinAnsi(link.replace(/^https?:\/\//i, "").replace(/\/$/, ""));
      const uri = /^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`;
      sheet.putLink(label, uri, { x, size: SIZE.small });
      x += measure(label, "regular", SIZE.small);
    });
  }

  /* Summary ----------------------------------------------------------------- */
  if (resume.summary.text.trim()) {
    section(sheet, "Summary");
    sheet.gap(2);
    sheet.paragraph(resume.summary.text);
  }

  /* Experience -------------------------------------------------------------- */
  if (resume.experience.length > 0) {
    section(sheet, "Experience");
    for (const entry of resume.experience) {
      entryHead(
        sheet,
        entry.role || entry.company,
        entry.role && entry.company ? `· ${entry.company}` : "",
        dateRange(entry.startDate, entry.endDate, entry.current),
      );
      if (entry.location) {
        sheet.advance(LEAD.small);
        sheet.put(encodeWinAnsi(entry.location), { size: SIZE.small, gray: QUIET });
      }
      sheet.gap(2);
      for (const bullet of entry.bullets) if (bullet.text.trim()) sheet.bullet(bullet.text);
    }
  }

  /* Projects ---------------------------------------------------------------- */
  if (resume.projects.length > 0) {
    section(sheet, "Projects");
    for (const project of resume.projects) {
      entryHead(sheet, project.name, project.role ? `· ${project.role}` : "", "");
      if (project.link) {
        sheet.advance(LEAD.small);
        const uri = /^[a-z][a-z0-9+.-]*:/i.test(project.link)
          ? project.link
          : `https://${project.link}`;
        sheet.putLink(
          encodeWinAnsi(project.link.replace(/^https?:\/\//i, "").replace(/\/$/, "")),
          uri,
          { size: SIZE.small },
        );
      }
      sheet.gap(2);
      for (const bullet of project.bullets) if (bullet.text.trim()) sheet.bullet(bullet.text);
    }
  }

  /* Education --------------------------------------------------------------- */
  if (resume.education.length > 0) {
    section(sheet, "Education");
    for (const entry of resume.education) {
      entryHead(
        sheet,
        entry.degree || entry.institution,
        entry.degree && entry.institution ? `· ${entry.institution}` : "",
        dateRange(entry.startDate, entry.endDate),
      );
      if (entry.location) {
        sheet.advance(LEAD.small);
        sheet.put(encodeWinAnsi(entry.location), { size: SIZE.small, gray: QUIET });
      }
      if (entry.details.trim()) {
        sheet.gap(2);
        sheet.paragraph(entry.details, { size: SIZE.small, lead: LEAD.small });
      }
    }
  }

  /* Skills ------------------------------------------------------------------ */
  const groups = resume.skills.filter((group) => group.skills.length > 0);
  if (groups.length > 0) {
    section(sheet, "Skills");
    sheet.gap(2);
    for (const group of groups) {
      const label = group.name ? `${group.name}: ` : "";
      sheet.paragraph(`${label}${group.skills.join(", ")}`);
    }
  }

  /* Languages --------------------------------------------------------------- */
  if (resume.languages.length > 0) {
    section(sheet, "Languages");
    sheet.gap(2);
    sheet.paragraph(
      resume.languages.map((l) => (l.level ? `${l.name} (${l.level})` : l.name)).join(", "),
    );
  }

  /* Certifications ---------------------------------------------------------- */
  if (resume.certifications.length > 0) {
    section(sheet, "Certifications");
    sheet.gap(2);
    for (const cert of resume.certifications) {
      const tail = [cert.issuer, cert.year].filter(Boolean).join(", ");
      sheet.paragraph(tail ? `${cert.name} — ${tail}` : cert.name);
    }
  }

  const total = sheet.pages.length;
  return sheet.pages.map((page, index) => {
    const footer = [
      text(PAGE.width / 2 - 10, PAGE.margin - 8, encodeWinAnsi(`${index + 1} / ${total}`), {
        size: 7.5,
        gray: QUIET,
      }),
    ];
    return {
      width: PAGE.width,
      height: PAGE.height,
      operators: [...page.operators, ...footer],
      links: page.links,
    };
  });
}

export function cvToPdf(resume: Resume): Uint8Array<ArrayBuffer> {
  const name = resume.personal.fullName.trim();
  return buildPdf(renderCvPages(resume), {
    title: name ? `${name} — CV` : "CV",
    lang: "en",
  });
}

export function cvPdfFilename(resume: Resume): string {
  const base = resume.personal.fullName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "cv"}-cv.pdf`;
}
