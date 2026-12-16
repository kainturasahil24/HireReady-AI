import {
  FileSearch,
  MessagesSquare,
  Route,
  Target,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import type { AnalysisTypeValue } from "@/lib/validations/schemas";

type ResultMeta = {
  label: string;
  icon: LucideIcon;
  href: string;
  tone: string;
};

export const RESULT_META: Record<AnalysisTypeValue, ResultMeta> = {
  RESUME_ANALYSIS: {
    label: "Resume analysis",
    icon: FileSearch,
    href: "/dashboard/resume-analyzer",
    tone: "bg-blue-50 text-blue-700",
  },
  JOB_MATCH: {
    label: "Job match",
    icon: Target,
    href: "/dashboard/job-matcher",
    tone: "bg-purple-50 text-purple-700",
  },
  RESUME_IMPROVEMENT: {
    label: "Resume rewrite",
    icon: Wand2,
    href: "/dashboard/resume-improver",
    tone: "bg-indigo-50 text-indigo-700",
  },
  MOCK_INTERVIEW: {
    label: "Mock interview",
    icon: MessagesSquare,
    href: "/dashboard/mock-interview",
    tone: "bg-emerald-50 text-emerald-700",
  },
  CAREER_ROADMAP: {
    label: "Career roadmap",
    icon: Route,
    href: "/dashboard/career-roadmap",
    tone: "bg-amber-50 text-amber-700",
  },
};

export const RESULT_TYPE_LIST: AnalysisTypeValue[] = [
  "RESUME_ANALYSIS",
  "JOB_MATCH",
  "RESUME_IMPROVEMENT",
  "MOCK_INTERVIEW",
  "CAREER_ROADMAP",
];
