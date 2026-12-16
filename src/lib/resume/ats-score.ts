import type { AiResumeAnalysis, AtsCriterion } from "@/lib/ai/schemas";

/**
 * HireReady ATS compatibility score (heuristic v1).
 *
 * This is a transparent checklist applied to the extracted resume text and the
 * structured analysis. It is NOT the score of any real company's proprietary
 * applicant tracking system. The total is the sum of the points earned below.
 *
 * Criteria and maximum points:
 *  1. Contact details (10)       email 4, phone 3, portfolio/LinkedIn link 3
 *  2. Standard sections (20)      summary 3, experience 5, education 4, skills 4, projects 4
 *  3. Layout and readability (15) 150-1,000 words 5, 60% short lines 5, clean characters 5
 *  4. Dates and chronology (10)   2+ year mentions 5, a date range or "Present" 5
 *  5. Quantified impact (15)      3+ metric lines 15, 1-2 metric lines 8, none 0
 *  6. Skills and keywords (20)    technical skills (8+ 10, 4-7 7, 1-3 4, 0 0)
 *                                 keyword gaps (0-3 10, 4-7 6, 8+ 3)
 *  7. Content completeness (10)   professional summary 2, work experience 3,
 *                                 education 3, projects 2
 * Total: 100 points.
 */

export const ATS_METHOD_ID = "hireready-ats-heuristic-v1";
export const ATS_DISCLAIMER =
  "The ATS compatibility score is a HireReady heuristic checklist. It is not a score from any company's proprietary ATS.";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
const LINK_PATTERN = /(?:https?:\/\/\S+|www\.\S+|(?:linkedin|github|gitlab|behance|dribbble)\.com\/\S+)/i;
const YEAR_PATTERN = /\b(?:19[5-9]\d|20[0-3]\d)\b/g;
const DATE_RANGE_PATTERN =
  /\b(?:19[5-9]\d|20[0-3]\d)\b[\s\S]{0,20}?(?:-|–|—|to)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?(?:(?:19[5-9]\d|20[0-3]\d)|present|current|now)\b/i;
const METRIC_PATTERN =
  /(?:\d+(?:\.\d+)?\s?%|\$\s?\d|\b\d[\d,.]*\s?(?:\+|k\b|m\b|million\b|users?\b|clients?\b|customers?\b|projects?\b|people\b|hours?\b|team members?\b|percent\b))/i;

const SECTION_HEADING_LIMIT = 48;

function getLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** A heading is a short line without digits that contains a section keyword. */
function hasHeading(lines: string[], pattern: RegExp): boolean {
  return lines.some(
    (line) =>
      line.length >= 2 &&
      line.length <= SECTION_HEADING_LIMIT &&
      !/\d/.test(line) &&
      pattern.test(line),
  );
}

function countSkillPoints(count: number, max: number): number {
  if (count >= 8) return max;
  if (count >= 4) return 7;
  if (count >= 1) return 4;
  return 0;
}

function countGapPoints(count: number): number {
  if (count <= 3) return 10;
  if (count <= 7) return 6;
  return 3;
}

export function scoreAts(input: {
  text: string;
  analysis: Pick<
    AiResumeAnalysis,
    | "professionalSummary"
    | "workExperience"
    | "education"
    | "projects"
    | "technicalSkills"
    | "missingKeywords"
  >;
}): { atsScore: number; atsBreakdown: AtsCriterion[] } {
  const text = input.text.replace(/\s+/g, " ").trim();
  const lines = getLines(input.text);
  const breakdown: AtsCriterion[] = [];

  /* 1. Contact details – 10 points */
  const hasEmail = EMAIL_PATTERN.test(text);
  const hasPhone = PHONE_PATTERN.test(text);
  const hasLink = LINK_PATTERN.test(text);
  const contactPoints = (hasEmail ? 4 : 0) + (hasPhone ? 3 : 0) + (hasLink ? 3 : 0);
  breakdown.push({
    id: "contact",
    label: "Contact details",
    description: "Email (4), phone (3) and a portfolio or LinkedIn link (3).",
    earned: contactPoints,
    max: 10,
    detail: `Email: ${hasEmail ? "found" : "missing"} · Phone: ${hasPhone ? "found" : "missing"} · Link: ${hasLink ? "found" : "missing"}`,
  });

  /* 2. Standard sections – 20 points */
  const hasSummary = hasHeading(lines, /\b(summary|profile|objective)\b/i);
  const hasExperience = hasHeading(lines, /\b(experience|employment|work history)\b/i);
  const hasEducation = hasHeading(lines, /\beducation\b/i);
  const hasSkills = hasHeading(lines, /\b(skills|competencies)\b/i);
  const hasProjects = hasHeading(lines, /\bprojects?\b/i);
  const sectionPoints =
    (hasSummary ? 3 : 0) +
    (hasExperience ? 5 : 0) +
    (hasEducation ? 4 : 0) +
    (hasSkills ? 4 : 0) +
    (hasProjects ? 4 : 0);
  const missingHeadings = [
    hasSummary ? null : "summary",
    hasExperience ? null : "experience",
    hasEducation ? null : "education",
    hasSkills ? null : "skills",
    hasProjects ? null : "projects",
  ].filter(Boolean);
  breakdown.push({
    id: "sections",
    label: "Standard sections",
    description:
      "Clear headings: summary (3), experience (5), education (4), skills (4), projects (4).",
    earned: sectionPoints,
    max: 20,
    detail: missingHeadings.length
      ? `Missing heading(s): ${missingHeadings.join(", ")}.`
      : "All five standard headings were found.",
  });

  /* 3. Layout and readability – 15 points */
  const words = text ? text.split(/\s+/).length : 0;
  const lengthPoints = words >= 150 && words <= 1_000 ? 5 : words >= 100 && words <= 1_300 ? 3 : 0;
  const nonEmptyLines = lines.length;
  const shortLines = lines.filter((line) => line.length <= 120).length;
  const shortLineRatio = nonEmptyLines ? shortLines / nonEmptyLines : 0;
  const linePoints = shortLineRatio >= 0.6 ? 5 : shortLineRatio >= 0.4 ? 3 : 0;
  const compact = input.text.replace(/\s/g, "");
  const readableChars = compact.replace(/[^\p{L}\p{N}]/gu, "").length;
  const readableRatio = compact.length ? readableChars / compact.length : 0;
  const cleanPoints = readableRatio >= 0.65 ? 5 : readableRatio >= 0.5 ? 3 : 0;
  breakdown.push({
    id: "layout",
    label: "Layout and readability",
    description:
      "150 to 1,000 words (5), at least 60% of lines are 120 characters or fewer (5), clean extractable text (5).",
    earned: lengthPoints + linePoints + cleanPoints,
    max: 15,
    detail: `${words} words · ${Math.round(shortLineRatio * 100)}% short lines · ${Math.round(readableRatio * 100)}% readable characters`,
  });

  /* 4. Dates and chronology – 10 points */
  const yearMatches = text.match(YEAR_PATTERN) ?? [];
  const yearPoints = yearMatches.length >= 2 ? 5 : yearMatches.length === 1 ? 2 : 0;
  const hasDateRange = DATE_RANGE_PATTERN.test(text);
  breakdown.push({
    id: "dates",
    label: "Dates and chronology",
    description: "At least two year mentions (5) and one date range or \"Present\" (5).",
    earned: yearPoints + (hasDateRange ? 5 : 0),
    max: 10,
    detail: `${yearMatches.length} year mention(s) · Date range: ${hasDateRange ? "found" : "not found"}`,
  });

  /* 5. Quantified impact – 15 points */
  const metricLines = lines.filter((line) => METRIC_PATTERN.test(line)).length;
  const impactPoints = metricLines >= 3 ? 15 : metricLines >= 1 ? 8 : 0;
  breakdown.push({
    id: "impact",
    label: "Quantified impact",
    description:
      "Lines with numbers, percentages, money or counts. 3 or more lines earn 15, 1 to 2 lines earn 8.",
    earned: impactPoints,
    max: 15,
    detail: `${metricLines} line(s) contain a measurable result or count.`,
  });

  /* 6. Skills and keywords – 20 points */
  const skillPoints = countSkillPoints(input.analysis.technicalSkills.length, 10);
  const gapPoints = countGapPoints(input.analysis.missingKeywords.length);
  breakdown.push({
    id: "keywords",
    label: "Skills and keywords",
    description:
      "Technical skills: 8 or more (10), 4 to 7 (7), 1 to 3 (4). Keyword gaps: 0 to 3 (10), 4 to 7 (6), 8 or more (3).",
    earned: skillPoints + gapPoints,
    max: 20,
    detail: `${input.analysis.technicalSkills.length} technical skill(s) listed · ${input.analysis.missingKeywords.length} keyword gap(s)`,
  });

  /* 7. Content completeness – 10 points */
  const completenessPoints =
    (input.analysis.professionalSummary.trim() ? 2 : 0) +
    (input.analysis.workExperience.length > 0 ? 3 : 0) +
    (input.analysis.education.length > 0 ? 3 : 0) +
    (input.analysis.projects.length > 0 ? 2 : 0);
  const missingContent = [
    input.analysis.professionalSummary.trim() ? null : "summary",
    input.analysis.workExperience.length > 0 ? null : "work experience",
    input.analysis.education.length > 0 ? null : "education",
    input.analysis.projects.length > 0 ? null : "projects",
  ].filter(Boolean);
  breakdown.push({
    id: "completeness",
    label: "Content completeness",
    description:
      "A professional summary (2), work experience (3), education (3) and projects (2) were found in the resume.",
    earned: completenessPoints,
    max: 10,
    detail: missingContent.length
      ? `No content found for: ${missingContent.join(", ")}.`
      : "All four content areas were found in the resume.",
  });

  const atsScore = Math.min(
    100,
    breakdown.reduce((total, item) => total + item.earned, 0),
  );

  return { atsScore, atsBreakdown: breakdown };
}
