import type { Metadata } from "next";
import { Route } from "lucide-react";
import { CareerRoadmap } from "@/components/features/career-roadmap";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Career Roadmap",
  description: "A phased plan to reach your target role.",
};

export default function CareerRoadmapPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Route}
        title="Career Roadmap"
        description="Turn your target role and available study time into a phased plan with skills, tasks, portfolio projects and milestones."
      />
      <CareerRoadmap />
    </div>
  );
}
