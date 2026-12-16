"use client";

import { InterviewSummaryView } from "@/components/results/interview-summary-view";
import { JobMatchView } from "@/components/results/job-match-view";
import { ResumeAnalysisView } from "@/components/results/resume-analysis-view";
import { ResumeImprovementView } from "@/components/results/resume-improvement-view";
import { RoadmapView } from "@/components/results/roadmap-view";
import { Alert } from "@/components/ui/alert";
import {
  interviewSessionResultSchema,
  jobMatchResultSchema,
  resumeAnalysisResultSchema,
  resumeImprovementResultSchema,
  roadmapResultSchema,
} from "@/lib/ai/schemas";
import type { AnalysisTypeValue } from "@/lib/validations/schemas";

/**
 * Safe display of a stored result. The JSON from the database is validated
 * again before rendering so an old or broken row can never crash the page.
 */
export function ResultRenderer({
  type,
  result,
}: {
  type: AnalysisTypeValue;
  result: unknown;
}) {
  switch (type) {
    case "RESUME_ANALYSIS": {
      const parsed = resumeAnalysisResultSchema.safeParse(result);
      return parsed.success ? (
        <ResumeAnalysisView result={parsed.data} />
      ) : (
        <FormatNotice />
      );
    }
    case "JOB_MATCH": {
      const parsed = jobMatchResultSchema.safeParse(result);
      return parsed.success ? <JobMatchView result={parsed.data} /> : <FormatNotice />;
    }
    case "RESUME_IMPROVEMENT": {
      const parsed = resumeImprovementResultSchema.safeParse(result);
      return parsed.success ? (
        <ResumeImprovementView result={parsed.data} />
      ) : (
        <FormatNotice />
      );
    }
    case "CAREER_ROADMAP": {
      const parsed = roadmapResultSchema.safeParse(result);
      return parsed.success ? <RoadmapView result={parsed.data} /> : <FormatNotice />;
    }
    case "MOCK_INTERVIEW": {
      const parsed = interviewSessionResultSchema.safeParse(result);
      return parsed.success ? (
        <InterviewSummaryView result={parsed.data} />
      ) : (
        <FormatNotice />
      );
    }
    default:
      return <FormatNotice />;
  }
}

function FormatNotice() {
  return (
    <Alert variant="warning" title="This result cannot be displayed">
      The saved result does not match the current format. Run the analysis again to get
      a fresh result.
    </Alert>
  );
}
