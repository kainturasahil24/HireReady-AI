import type { Metadata } from "next";
import { Wand2 } from "lucide-react";
import { ResumeImprover } from "@/components/features/resume-improver";
import { ToolHeader } from "@/components/shared/tool-header";

export const metadata: Metadata = {
  title: "Resume Improver",
  description: "Rewrite weak resume content with AI.",
};

export default function ResumeImproverPage() {
  return (
    <div className="space-y-6">
      <ToolHeader
        icon={Wand2}
        title="Resume Improver"
        description="Get a rewritten summary, stronger bullets with before/after views and keywords to add. Content is rewritten from your own resume, not invented."
      />
      <ResumeImprover />
    </div>
  );
}
