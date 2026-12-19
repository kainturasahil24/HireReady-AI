import { z } from "zod";

/**
 * Request validation schemas shared by API routes and forms.
 * Keeping them in one place guarantees the client and server agree on limits.
 */

export const ANALYSIS_TYPES = [
  "RESUME_ANALYSIS",
  "JOB_MATCH",
  "RESUME_IMPROVEMENT",
  "CAREER_ROADMAP",
  "MOCK_INTERVIEW",
] as const;

export type AnalysisTypeValue = (typeof ANALYSIS_TYPES)[number];

export const EXPERIENCE_LEVELS = ["entry", "mid", "senior"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const INTERVIEW_TYPES = ["technical", "hr", "project", "mixed"] as const;
export type InterviewType = (typeof INTERVIEW_TYPES)[number];

export const INTERVIEW_DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type InterviewDifficulty = (typeof INTERVIEW_DIFFICULTIES)[number];

export const IMPROVE_TONES = ["impactful", "concise", "ats_friendly"] as const;
export type ImproveTone = (typeof IMPROVE_TONES)[number];

export const INTERVIEW_FOCUS = ["mixed", "behavioral", "technical"] as const;
export type InterviewFocus = (typeof INTERVIEW_FOCUS)[number];

/** Trim a string and turn an empty value into undefined. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer.`)
    .optional()
    .transform((value) => (value ? value : undefined));

const resumeText = z
  .string()
  .trim()
  .min(150, "Resume text must be at least 150 characters.")
  .max(20_000, "Resume text must be 20,000 characters or fewer.");

const jobDescription = z
  .string()
  .trim()
  .min(80, "Job description must be at least 80 characters.")
  .max(15_000, "Job description must be 15,000 characters or fewer.");

/**
 * Resume Analyzer input. Send either resumeId (an uploaded PDF or DOCX resume) or
 * resumeText (pasted text). Send only one of them.
 */
export const resumeAnalyzeSchema = z
  .object({
    resumeId: z
      .string()
      .trim()
      .min(1, "Upload a PDF or DOCX resume first.")
      .max(64)
      .optional(),
    resumeText: resumeText.optional(),
    targetRole: optionalText(120),
  })
  .refine((data) => Boolean(data.resumeId || data.resumeText), {
    message: "Upload a PDF or DOCX resume first.",
    path: ["resumeId"],
  })
  .refine((data) => !(data.resumeId && data.resumeText), {
    message: "Send a resumeId or resumeText, not both.",
    path: ["resumeId"],
  });
export type ResumeAnalyzeInput = z.infer<typeof resumeAnalyzeSchema>;

/**
 * Job Matcher input. Send either resumeId (an uploaded PDF or DOCX resume) or
 * resumeText (pasted text). Send only one of them.
 */
export const jobMatchSchema = z
  .object({
    resumeId: z.string().trim().min(1, "Select an uploaded resume.").max(64).optional(),
    resumeText: resumeText.optional(),
    jobDescription,
    jobTitle: optionalText(120),
    company: optionalText(120),
  })
  .refine((data) => Boolean(data.resumeId || data.resumeText), {
    message: "Select an uploaded resume first.",
    path: ["resumeId"],
  })
  .refine((data) => !(data.resumeId && data.resumeText), {
    message: "Send a resumeId or resumeText, not both.",
    path: ["resumeId"],
  });
export type JobMatchInput = z.infer<typeof jobMatchSchema>;

export const IMPROVEMENT_SECTIONS = ["summary", "experience", "project"] as const;
export type ImprovementSectionValue = (typeof IMPROVEMENT_SECTIONS)[number];

/**
 * Resume Improver input. Send resumeId (uploaded PDF or DOCX) or resumeText, not both.
 * Add regenerate to ask for a new wording for one suggestion.
 */
export const resumeImproveSchema = z
  .object({
    resumeId: z.string().trim().min(1, "Select an uploaded resume.").max(64).optional(),
    resumeText: resumeText.optional(),
    targetRole: optionalText(120),
    jobDescription: optionalText(15_000),
    tone: z.enum(IMPROVE_TONES).default("impactful"),
    regenerate: z
      .object({
        section: z.enum(IMPROVEMENT_SECTIONS),
        original: z.string().trim().min(1).max(4_000),
        previous: z.string().trim().min(1).max(4_000),
      })
      .optional(),
  })
  .refine((data) => Boolean(data.resumeId || data.resumeText), {
    message: "Select an uploaded resume first.",
    path: ["resumeId"],
  })
  .refine((data) => !(data.resumeId && data.resumeText), {
    message: "Send a resumeId or resumeText, not both.",
    path: ["resumeId"],
  });
export type ResumeImproveInput = z.infer<typeof resumeImproveSchema>;

/** Body for accepting one suggestion. The user may edit the improved text. */
export const acceptImprovementSchema = z.object({
  analysisId: z.string().trim().min(1).max(64),
  section: z.enum(IMPROVEMENT_SECTIONS),
  originalText: z.string().trim().min(1, "The original text is missing.").max(4_000),
  improvedText: z
    .string()
    .trim()
    .min(1, "Write the improved text before you accept.")
    .max(4_000),
});
export type AcceptImprovementInput = z.infer<typeof acceptImprovementSchema>;

export const interviewStartSchema = z
  .object({
    resumeId: z.string().trim().min(1, "Select an uploaded resume.").max(64).optional(),
    resumeText: resumeText.optional(),
    jobDescription: z
      .string()
      .trim()
      .min(80, "Job description must be at least 80 characters.")
      .max(15_000, "Job description must be 15,000 characters or fewer.")
      .optional(),
    jobTitle: optionalText(120),
    company: optionalText(120),
    role: optionalText(100),
    interviewType: z.enum(INTERVIEW_TYPES).default("mixed"),
    difficulty: z.enum(INTERVIEW_DIFFICULTIES).default("medium"),
    questionCount: z.coerce.number().int().min(3).max(8).default(5),
  })
  .refine((data) => Boolean(data.resumeId || data.resumeText), {
    message: "Select an uploaded resume first.",
    path: ["resumeId"],
  })
  .refine((data) => !(data.resumeId && data.resumeText), {
    message: "Send a resumeId or resumeText, not both.",
    path: ["resumeId"],
  });
export type InterviewStartInput = z.infer<typeof interviewStartSchema>;

/** One evaluated answer, as returned by the AI and sent back for later turns. */
export const interviewEvaluationSchema = z.object({
  score: z.number().min(0).max(100),
  strengths: z.array(z.string().trim().min(1).max(500)).max(8),
  improvements: z.array(z.string().trim().min(1).max(500)).max(8),
  modelAnswer: z.string().trim().min(1).max(4_000),
});
export type InterviewEvaluation = z.infer<typeof interviewEvaluationSchema>;

export const interviewAnswerSchema = z.object({
  /** Id of the interview session created by /api/interview/start. */
  sessionId: z.string().trim().min(1, "Start an interview first.").max(64),
  answer: z.string().trim().min(1, "Write an answer before you continue.").max(6_000),
});
export type InterviewAnswerInput = z.infer<typeof interviewAnswerSchema>;

export const interviewFinishSchema = z.object({
  sessionId: z.string().trim().min(1, "Start an interview first.").max(64),
});
export type InterviewFinishInput = z.infer<typeof interviewFinishSchema>;

export const roadmapSchema = z.object({
  targetRole: z.string().trim().min(2, "Enter a target role.").max(100),
  currentLevel: z.enum(EXPERIENCE_LEVELS).default("entry"),
  currentSkills: optionalText(2_000),
  timelineWeeks: z.coerce.number().int().min(4).max(52).default(12),
  weeklyHours: z.coerce.number().int().min(1).max(40).default(6),
  resumeId: z.string().trim().min(1).max(64).optional(),
  resumeText: resumeText.optional(),
  jobDescription: optionalText(15_000),
  missingSkills: optionalText(2_000),
  weakTopics: optionalText(2_000),
  interviewSessionId: z.string().trim().min(1).max(64).optional(),
});
export type RoadmapInput = z.infer<typeof roadmapSchema>;

export const settingsSchema = z.object({
  fullName: optionalText(100),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(200)
    .optional()
    .or(z.literal(""))
    .transform((value) => (value ? value : undefined)),
  targetRole: optionalText(100),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  weeklyHours: z.coerce.number().int().min(1).max(60),
  emailUpdates: z.boolean(),
  interviewReminders: z.boolean(),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password must be 72 characters or fewer.")
  .regex(/[A-Za-z]/, "Password must contain a letter.")
  .regex(/[0-9]/, "Password must contain a number.");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address.")
  .max(254, "Email must be 254 characters or fewer.");

export const signupSchema = z.object({
  name: optionalText(100),
  email: emailSchema,
  password: passwordSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(72),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(1, "Verification token is required.").max(128),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(1, "Reset token is required.").max(128),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const resultsQuerySchema = z.object({
  type: z.enum(ANALYSIS_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Flatten Zod issues into a field -> messages map for form display. */
export function fieldErrorsFrom(error: z.ZodError): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_form";
    result[key] = [...(result[key] ?? []), issue.message];
  }
  return result;
}
