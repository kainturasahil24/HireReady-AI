import { z } from "zod";

/**
 * Schemas for AI output. Every AI response is validated against these
 * before it reaches the database or the UI.
 */

const score = z.number().min(0).max(100).transform((value) => Math.round(value));

/* ------------------------- Resume Analyzer output ------------------------- */

/** A short text value from the AI. Missing, null and numeric values become null or text. */
const optionalLine = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "number" ? String(value) : value),
    z
      .string()
      .trim()
      .max(max)
      .nullish()
      .transform((value) => (value ? value : null)),
  );

const resumeTextLine = (max: number) => z.string().trim().min(1).max(max);

const resumeEducationSchema = z.object({
  institution: resumeTextLine(200),
  degree: optionalLine(150),
  fieldOfStudy: optionalLine(150),
  startDate: optionalLine(40),
  endDate: optionalLine(40),
  details: optionalLine(500),
});

export const resumeExperienceSchema = z.object({
  company: resumeTextLine(200),
  role: resumeTextLine(150),
  location: optionalLine(120),
  startDate: optionalLine(40),
  endDate: optionalLine(40),
  highlights: z.array(resumeTextLine(600)).max(10).default([]),
});

export const resumeProjectSchema = z.object({
  name: resumeTextLine(200),
  description: resumeTextLine(1_000),
  technologies: z.array(resumeTextLine(60)).max(15).default([]),
});

export const resumeSuggestionSchema = z.object({
  title: resumeTextLine(160),
  detail: resumeTextLine(800),
  priority: z.enum(["high", "medium", "low"]),
});

/** Shape the AI must return. The ATS score is NOT part of the AI output. */
export const aiResumeAnalysisSchema = z.object({
  overallScore: score,
  /** Overall review of the resume's quality and clarity. */
  summary: resumeTextLine(1_500),
  /** Candidate profile built only from facts in the resume. */
  professionalSummary: resumeTextLine(1_500),
  education: z.array(resumeEducationSchema).max(8).default([]),
  workExperience: z.array(resumeExperienceSchema).max(12).default([]),
  technicalSkills: z.array(resumeTextLine(80)).max(40).default([]),
  softSkills: z.array(resumeTextLine(80)).max(25).default([]),
  projects: z.array(resumeProjectSchema).max(10).default([]),
  strengths: z.array(resumeTextLine(500)).max(10).default([]),
  weaknesses: z.array(resumeTextLine(500)).max(10).default([]),
  formattingSuggestions: z.array(resumeSuggestionSchema).max(10).default([]),
  contentSuggestions: z.array(resumeSuggestionSchema).max(10).default([]),
  missingKeywords: z.array(resumeTextLine(80)).max(25).default([]),
});
export type AiResumeAnalysis = z.infer<typeof aiResumeAnalysisSchema>;

/** One line of the transparent HireReady ATS heuristic. */
export const atsCriterionSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(100),
  description: z.string().min(1).max(300),
  earned: z.number().min(0).max(100),
  max: z.number().min(1).max(100),
  detail: z.string().max(300),
});
export type AtsCriterion = z.infer<typeof atsCriterionSchema>;

/**
 * Stored Resume Analyzer result.
 * atsScore and atsBreakdown are computed on the server by the heuristic in
 * src/lib/resume/ats-score.ts, not by the AI.
 */
export const resumeAnalysisResultSchema = aiResumeAnalysisSchema.extend({
  atsScore: score,
  atsBreakdown: z.array(atsCriterionSchema).min(1).max(12),
});
export type ResumeAnalysisResult = z.infer<typeof resumeAnalysisResultSchema>;

/* ------------------------- Job Matcher output ------------------------- */

export const jobImportanceSchema = z.enum(["required", "preferred"]);
export type JobImportance = z.infer<typeof jobImportanceSchema>;

export const jobMatchedSkillSchema = z.object({
  name: resumeTextLine(80),
  importance: jobImportanceSchema,
});
export type JobMatchSkill = z.infer<typeof jobMatchedSkillSchema>;

export const jobRelevantExperienceSchema = z.object({
  title: resumeTextLine(150),
  company: optionalLine(150),
  whyRelevant: resumeTextLine(600),
});
export type JobRelevantExperience = z.infer<typeof jobRelevantExperienceSchema>;

export const jobRelevantProjectSchema = z.object({
  name: resumeTextLine(150),
  whyRelevant: resumeTextLine(600),
});
export type JobRelevantProject = z.infer<typeof jobRelevantProjectSchema>;

/** Shape the AI must return. Matched and missing skills are NOT AI output. */
export const aiJobMatchSchema = z.object({
  /** AI judgement of the overall fit, 0 to 100. */
  semanticRelevance: score,
  summary: resumeTextLine(1_500),
  requiredSkills: z.array(resumeTextLine(80)).max(30).default([]),
  preferredSkills: z.array(resumeTextLine(80)).max(30).default([]),
  relevantExperience: z.array(jobRelevantExperienceSchema).max(10).default([]),
  relevantProjects: z.array(jobRelevantProjectSchema).max(10).default([]),
  recommendations: z.array(resumeSuggestionSchema).max(8).default([]),
});
export type AiJobMatchAnalysis = z.infer<typeof aiJobMatchSchema>;

/**
 * Stored Job Matcher result.
 * Skills, skillCoverage and matchPercentage are verified and computed on the
 * server (src/lib/jobs/scoring.ts), not by the AI.
 */
export const jobMatchResultSchema = z.object({
  matchPercentage: score,
  skillCoverage: score,
  semanticRelevance: score,
  summary: resumeTextLine(1_500),
  requiredSkills: z.array(resumeTextLine(80)).max(25),
  preferredSkills: z.array(resumeTextLine(80)).max(20),
  matchedSkills: z.array(jobMatchedSkillSchema).max(45),
  missingSkills: z.array(jobMatchedSkillSchema).max(45),
  relevantExperience: z.array(jobRelevantExperienceSchema).max(10),
  relevantProjects: z.array(jobRelevantProjectSchema).max(10),
  recommendations: z.array(resumeSuggestionSchema).max(8),
});
export type JobMatchResult = z.infer<typeof jobMatchResultSchema>;

/* ---------------------- Resume Improver output ---------------------- */

export const improvementSectionSchema = z.enum(["summary", "experience", "project"]);
export type ImprovementSection = z.infer<typeof improvementSectionSchema>;

export const improvementTagSchema = z.enum([
  "grammar",
  "action_verbs",
  "clarity",
  "professional_tone",
  "job_customization",
]);
export type ImprovementTag = z.infer<typeof improvementTagSchema>;

/** One before/after rewrite suggestion. */
export const resumeImprovementSuggestionSchema = z.object({
  section: improvementSectionSchema,
  /** Exact text from the resume. */
  original: resumeTextLine(4_000),
  /** AI-generated rewrite. */
  improved: resumeTextLine(4_000),
  reason: resumeTextLine(600),
  tags: z.array(improvementTagSchema).min(1).max(5),
});
export type ResumeImprovementSuggestion = z.infer<typeof resumeImprovementSuggestionSchema>;

export const actionVerbSuggestionSchema = z.object({
  phrase: resumeTextLine(80),
  strongerOptions: z.array(resumeTextLine(40)).min(1).max(4),
});
export type ActionVerbSuggestion = z.infer<typeof actionVerbSuggestionSchema>;

/** Shape the AI returns for the full improvement pass. */
export const aiResumeImprovementSchema = z.object({
  summary: resumeTextLine(1_500),
  suggestions: z.array(resumeImprovementSuggestionSchema).max(16).default([]),
  actionVerbSuggestions: z.array(actionVerbSuggestionSchema).max(10).default([]),
  tips: z.array(resumeTextLine(500)).max(8).default([]),
});
export type AiResumeImprovement = z.infer<typeof aiResumeImprovementSchema>;

/** Shape the AI returns when it regenerates one suggestion. */
export const aiRegeneratedImprovementSchema = z.object({
  improved: resumeTextLine(4_000),
  reason: resumeTextLine(600),
  tags: z.array(improvementTagSchema).min(1).max(5),
});
export type AiRegeneratedImprovement = z.infer<typeof aiRegeneratedImprovementSchema>;

/**
 * Stored Resume Improver result.
 * Every item is checked on the server before display: the original must exist
 * in the resume text, and the rewrite may not add numbers, known skills or
 * degrees/certifications.
 */
export const resumeImprovementResultSchema = z.object({
  summary: resumeTextLine(1_500),
  suggestions: z.array(resumeImprovementSuggestionSchema).max(12),
  actionVerbSuggestions: z.array(actionVerbSuggestionSchema).max(8),
  tips: z.array(resumeTextLine(500)).max(6),
});
export type ResumeImprovementResult = z.infer<typeof resumeImprovementResultSchema>;

export const interviewQuestionSchema = z.object({
  question: z.string().min(1).max(1_000),
  category: z.enum(["behavioral", "technical", "situational"]),
});
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;

/** One evaluated interview answer. modelAnswer is the suggested answer. */
export const interviewEvaluationSchema = z.object({
  score,
  /** Points the candidate got right. */
  strengths: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  /** Concepts the answer missed. */
  missingConcepts: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  /** Explanation of mistakes. */
  mistakes: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  /** Improvement advice. */
  improvements: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  /** Suggested strong answer. */
  modelAnswer: z.string().trim().min(1).max(4_000),
});
export type InterviewEvaluation = z.infer<typeof interviewEvaluationSchema>;

export const interviewAnswerResultSchema = z.object({
  evaluation: interviewEvaluationSchema,
  nextQuestion: interviewQuestionSchema.nullable(),
  finalSummary: z.string().nullable(),
});
export type InterviewAnswerResult = z.infer<typeof interviewAnswerResultSchema>;

export const interviewStartResultSchema = z.object({
  question: interviewQuestionSchema,
});
export type InterviewStartResult = z.infer<typeof interviewStartResultSchema>;

export const interviewTopicPerformanceSchema = z.object({
  topic: z.string().trim().min(1).max(120),
  score,
  note: optionalLine(300),
});
export type InterviewTopicPerformance = z.infer<typeof interviewTopicPerformanceSchema>;

export const interviewFinalReportSchema = z.object({
  overallScore: score,
  topicPerformance: z.array(interviewTopicPerformanceSchema).max(12).default([]),
  strengths: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  weaknesses: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  recommendedTopics: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
  summary: z.string().trim().min(1).max(2_000),
});
export type InterviewFinalReport = z.infer<typeof interviewFinalReportSchema>;

/** Stored shape of a completed mock interview (Analysis type MOCK_INTERVIEW). */
export const interviewSessionResultSchema = z.object({
  role: z.string().min(1),
  level: z.string().min(1),
  focus: z.string().min(1),
  interviewType: z.string().min(1).default("mixed"),
  difficulty: z.string().min(1).default("medium"),
  averageScore: score.nullable(),
  finalSummary: z.string().nullable(),
  topicPerformance: z.array(interviewTopicPerformanceSchema).default([]),
  strengths: z.array(z.string()).default([]),
  weaknesses: z.array(z.string()).default([]),
  recommendedTopics: z.array(z.string()).default([]),
  history: z.array(
    z.object({
      question: z.string().min(1),
      answer: z.string().min(1),
    }),
  ),
  evaluations: z.array(interviewEvaluationSchema),
  scores: z.array(score),
});
export type InterviewSessionResult = z.infer<typeof interviewSessionResultSchema>;

export const roadmapSkillPlanSchema = z.object({
  skill: z.string().trim().min(1).max(120),
  priority: z.enum(["high", "medium", "low"]),
  reason: z.string().trim().min(1).max(500),
  project: z.string().trim().min(1).max(300),
  task: z.string().trim().min(1).max(500),
  duration: z.string().trim().min(1).max(80),
});
export type RoadmapSkillPlan = z.infer<typeof roadmapSkillPlanSchema>;

export const roadmapResultSchema = z.object({
  summary: z.string().min(1),
  skillPlan: z.array(roadmapSkillPlanSchema).max(12).default([]),
  phases: z
    .array(
      z.object({
        title: z.string().min(1),
        duration: z.string().min(1),
        focus: z.string().min(1),
        skills: z.array(z.string().min(1)).max(15),
        tasks: z.array(z.string().min(1)).max(10),
        milestone: z.string().min(1),
      }),
    )
    .min(1)
    .max(8),
  projects: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().min(1),
        skills: z.array(z.string().min(1)).max(10),
      }),
    )
    .max(8),
  tips: z.array(z.string().min(1)).max(10),
});
export type RoadmapResult = z.infer<typeof roadmapResultSchema>;
