import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { ResultsExplorer } from "@/components/features/results-explorer";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Results",
  description: "Every saved analysis in one place.",
};

export default function ResultsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={BarChart3}
        title="Results"
        description="Every completed analysis is saved here with its scores, charts and details. Filter by type and open any result."
      />
      <ResultsExplorer />
    </div>
  );
}
