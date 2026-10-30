import type { Resume } from "./schema";

/**
 * Plain checks on a CV before it is sent, for the readers that parse it.
 *
 * These are observations, not a score: each one names something concrete in the
 * document and says why a reader might trip on it. Nothing here claims to know
 * what any particular applicant tracking system does, because they differ and
 * most do not publish it. A CV with no findings is not "ATS approved"; it is a
 * CV these checks found nothing to say about.
 */

export type CvFindingCode =
  | "no-name"
  | "no-email"
  | "no-phone"
  | "no-experience"
  | "experience-without-dates"
  | "long-bullet"
  | "long-summary"
  | "many-pages"
  | "link-without-address";

export type CvFinding = { code: CvFindingCode; message: string; key?: string };

const LONG_BULLET = 400;
const LONG_SUMMARY = 1_200;
const MAX_PAGES = 2;

export function checkCvBasics(resume: Resume, pageCount?: number): CvFinding[] {
  const findings: CvFinding[] = [];
  const { personal } = resume;

  if (!personal.fullName.trim()) {
    findings.push({ code: "no-name", message: "The CV has no name at the top." });
  }
  if (!personal.email.trim()) {
    findings.push({ code: "no-email", message: "There is no email address to reach you on." });
  }
  if (!personal.phone.trim()) {
    findings.push({
      code: "no-phone",
      message: "There is no phone number. Many forms ask for one.",
    });
  }

  if (resume.experience.length === 0) {
    findings.push({ code: "no-experience", message: "There is no work experience section." });
  }
  for (const entry of resume.experience) {
    if (!entry.startDate.trim()) {
      findings.push({
        code: "experience-without-dates",
        message: `${entry.role || entry.company || "An experience entry"} has no start date, which makes the order of your career harder to read.`,
        key: `experience/${entry.id}`,
      });
    }
    for (const bullet of entry.bullets) {
      if (bullet.text.length > LONG_BULLET) {
        findings.push({
          code: "long-bullet",
          message: "A bullet runs past 400 characters and is likely to be skimmed.",
          key: `experience/${entry.id}/bullets/${bullet.id}`,
        });
      }
    }
  }

  if (resume.summary.text.length > LONG_SUMMARY) {
    findings.push({
      code: "long-summary",
      message: "The summary is long. A few sentences is usually what gets read.",
    });
  }

  if (pageCount !== undefined && pageCount > MAX_PAGES) {
    findings.push({
      code: "many-pages",
      message: `The CV runs to ${pageCount} pages. Two is the usual ceiling; nothing was cut to fit.`,
    });
  }

  for (const link of personal.links) {
    if (link.trim() && !/[./]/.test(link)) {
      findings.push({
        code: "link-without-address",
        message: `"${link.slice(0, 40)}" does not look like an address, so it will not be clickable.`,
      });
    }
  }

  return findings;
}
