import type { Metadata } from "next";
import { FileSearch } from "lucide-react";
import { ResumeAnalyzer } from "@/components/features/resume-analyzer";
import { ToolHeader } from "@/components/shared/tool-header";

export const metadata: Metadata = {
  title: "Resume Analyzer",
  description: "Score your resume and find improvement areas.",
};

export default function ResumeAnalyzerPage() {
  return (
    <div className="space-y-6">
      <ToolHeader
        icon={FileSearch}
        title="Resume Analyzer"
        description="Upload a PDF or DOCX resume to get a candidate summary, skills, strengths, weaknesses, formatting and content suggestions, and a transparent ATS compatibility estimate. The ATS estimate uses a documented HireReady checklist, not a real company's ATS."
      />
      <ResumeAnalyzer />
    </div>
  );
}
