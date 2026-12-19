import type {
  AnalysisTypeValue,
  ExperienceLevel,
} from "@/lib/validations/schemas";

/** Shared response types for the JSON API. Imported by both client and server. */

export type ApiErrorBody = {
  ok: false;
  error: {
    code: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
};

export type ApiSuccessBody<T> = { ok: true; data: T };

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  emailVerifiedAt: string | null;
};

export type AcceptImprovementResponse = {
  id: string;
  accepted: true;
  updatedExisting?: boolean;
};

export type SavedAnalysis<T> = {
  /** Null when the database is not configured: the result is not stored. */
  id: string | null;
  saved: boolean;
  /** True when an existing saved analysis was returned instead of a new AI call. */
  duplicate?: boolean;
  result: T;
};

/** Metadata for an uploaded PDF or DOCX resume. */
export type UploadedResume = {
  resumeId: string;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  extractedChars: number;
};

/** One uploaded PDF or DOCX resume in the user's resume list. */
export type ResumeListItem = {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  extractedChars: number;
  createdAt: string;
};

export type AnalysisSummary = {
  id: string;
  type: AnalysisTypeValue;
  title: string;
  score: number | null;
  createdAt: string;
};

export type AnalysisDetail = AnalysisSummary & {
  input: Record<string, unknown>;
  result: unknown;
};

export type ResultsOverview = {
  total: number;
  averageScore: number | null;
  counts: Record<AnalysisTypeValue, number>;
};

export type ResultsListResponse = {
  items: AnalysisSummary[];
  overview: ResultsOverview;
};

export type Settings = {
  fullName: string | null;
  email: string | null;
  targetRole: string | null;
  experienceLevel: ExperienceLevel;
  weeklyHours: number;
  emailUpdates: boolean;
  interviewReminders: boolean;
  updatedAt: string | null;
};

export type SystemStatus = {
  aiConfigured: boolean;
  databaseConfigured: boolean;
  emailConfigured: boolean;
  model: string;
};
