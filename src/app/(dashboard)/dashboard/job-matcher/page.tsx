import type { Metadata } from "next";
import { Target } from "lucide-react";
import { JobMatcher } from "@/components/features/job-matcher";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Job Matcher",
  description: "Compare your resume with a job description.",
};

export default function JobMatcherPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Target}
        title="Job Matcher"
        description="Select one of your uploaded PDF resumes and paste a job description. You get a match percentage, required and preferred skills, matched and missing skills, relevant experience and job-specific tips in simple words."
      />
      <JobMatcher />
    </div>
  );
}
