/** Shared weights and notes for the Job Matcher. Safe to import in the browser. */

/** Required skills count twice as much as preferred skills. */
export const SKILL_WEIGHT_REQUIRED = 2;
export const SKILL_WEIGHT_PREFERRED = 1;

/** Final match percentage = 70% deterministic skill coverage + 30% AI relevance. */
export const SKILL_COVERAGE_WEIGHT = 70;
export const SEMANTIC_RELEVANCE_WEIGHT = 30;

export const JOB_MATCH_MAX_REQUIRED_SKILLS = 25;
export const JOB_MATCH_MAX_PREFERRED_SKILLS = 20;

export const JOB_MATCH_DISCLAIMER =
  "The match percentage is a HireReady guide, not a hiring decision. Skill coverage is a fixed word check on your resume text: a skill counts only when it appears there. The AI adds the relevance review and recommendations.";
