import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { MockInterview } from "@/components/features/mock-interview";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "AI Mock Interview",
  description: "Practise role-specific interview questions.",
};

export default function MockInterviewPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={MessagesSquare}
        title="AI Mock Interview"
        description="Pick a role and level. The AI asks one question at a time, scores each answer and gives you a sample strong answer."
      />
      <MockInterview />
    </div>
  );
}
