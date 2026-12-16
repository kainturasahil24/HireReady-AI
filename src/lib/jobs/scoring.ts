import type {
  AiJobMatchAnalysis,
  JobMatchResult,
  JobMatchSkill,
} from "@/lib/ai/schemas";
import { jobMatchResultSchema } from "@/lib/ai/schemas";
import {
  JOB_MATCH_MAX_PREFERRED_SKILLS,
  JOB_MATCH_MAX_REQUIRED_SKILLS,
  SEMANTIC_RELEVANCE_WEIGHT,
  SKILL_COVERAGE_WEIGHT,
  SKILL_WEIGHT_PREFERRED,
  SKILL_WEIGHT_REQUIRED,
} from "@/lib/jobs/constants";
import {
  filterSkillsInText,
  skillIdentity,
  valueAppearsInText,
} from "@/lib/jobs/skill-matcher";

/**
 * Build the stored Job Matcher result from one validated AI response plus
 * deterministic checks on the real texts.
 *
 * Rules:
 * - A skill is kept only if it appears in the job description text.
 * - A job skill counts as matched only if it appears in the resume text.
 * - AI-listed experience and projects are kept only if their title, company
 *   (when given) or project name appears in the resume text.
 * - skillCoverage = weighted matched skills / weighted job skills.
 *   Required skills have weight 2, preferred skills have weight 1.
 * - matchPercentage = round(0.7 * skillCoverage + 0.3 * semanticRelevance).
 *   When the job description has no verified skills, the AI relevance is used.
 */
export function buildJobMatchResult(input: {
  resumeText: string;
  jobDescription: string;
  analysis: AiJobMatchAnalysis;
}): JobMatchResult {
  const { resumeText, jobDescription, analysis } = input;

  // 1. Skills must come from the job description text.
  const requiredSkills = filterSkillsInText(
    analysis.requiredSkills,
    jobDescription,
  ).slice(0, JOB_MATCH_MAX_REQUIRED_SKILLS);

  const requiredIds = new Set(requiredSkills.map(skillIdentity));
  const preferredSkills = filterSkillsInText(
    analysis.preferredSkills,
    jobDescription,
  )
    .filter((skill) => !requiredIds.has(skillIdentity(skill)))
    .slice(0, JOB_MATCH_MAX_PREFERRED_SKILLS);

  // 2. Matched skills must appear in the resume text. Nothing else can match.
  const matchedSkills: JobMatchSkill[] = [];
  const missingSkills: JobMatchSkill[] = [];

  for (const name of requiredSkills) {
    const matched = filterSkillsInText([name], resumeText).length > 0;
    const entry: JobMatchSkill = { name, importance: "required" };
    if (matched) matchedSkills.push(entry);
    else missingSkills.push(entry);
  }
  for (const name of preferredSkills) {
    const matched = filterSkillsInText([name], resumeText).length > 0;
    const entry: JobMatchSkill = { name, importance: "preferred" };
    if (matched) matchedSkills.push(entry);
    else missingSkills.push(entry);
  }

  // 3. Deterministic skill coverage and final match percentage.
  const matchedRequired = matchedSkills.filter((s) => s.importance === "required").length;
  const matchedPreferred = matchedSkills.filter((s) => s.importance === "preferred").length;
  const totalWeight =
    requiredSkills.length * SKILL_WEIGHT_REQUIRED +
    preferredSkills.length * SKILL_WEIGHT_PREFERRED;
  const matchedWeight =
    matchedRequired * SKILL_WEIGHT_REQUIRED +
    matchedPreferred * SKILL_WEIGHT_PREFERRED;

  const skillCoverage =
    totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : 0;
  const semanticRelevance = analysis.semanticRelevance;
  const matchPercentage =
    totalWeight > 0
      ? Math.round(
          (skillCoverage * SKILL_COVERAGE_WEIGHT +
            semanticRelevance * SEMANTIC_RELEVANCE_WEIGHT) /
            100,
        )
      : semanticRelevance;

  // 4. Keep only experience and projects that really exist in the resume.
  const relevantExperience = analysis.relevantExperience
    .filter((item) => {
      const titleFound = valueAppearsInText(item.title, resumeText);
      const companyFound = item.company ? valueAppearsInText(item.company, resumeText) : true;
      return titleFound && companyFound;
    })
    .slice(0, 5);

  const relevantProjects = analysis.relevantProjects
    .filter((item) => valueAppearsInText(item.name, resumeText))
    .slice(0, 5);

  // 5. Validate the complete result before it is saved or returned.
  return jobMatchResultSchema.parse({
    matchPercentage,
    skillCoverage,
    semanticRelevance,
    summary: analysis.summary,
    requiredSkills,
    preferredSkills,
    matchedSkills,
    missingSkills,
    relevantExperience,
    relevantProjects,
    recommendations: analysis.recommendations,
  });
}
