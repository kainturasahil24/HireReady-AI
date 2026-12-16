import Link from "next/link";
import type { Metadata } from "next";
import { LayoutDashboard, Sparkles } from "lucide-react";
import { Overview } from "@/components/features/overview";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Overview",
  description: "Your career preparation at a glance.",
};

export default function OverviewPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={LayoutDashboard}
        title="Overview"
        description="Your saved results, score trend and shortcuts to every AI tool."
        actions={
          <Button asChild variant="accent">
            <Link href="/dashboard/resume-analyzer">
              <Sparkles aria-hidden />
              Analyze my resume
            </Link>
          </Button>
        }
      />
      <Overview />
    </div>
  );
}
