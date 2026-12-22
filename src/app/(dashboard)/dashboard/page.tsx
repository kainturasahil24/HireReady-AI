import Link from "next/link";
import type { Metadata } from "next";
import { LayoutDashboard, Sparkles } from "lucide-react";
import { Overview } from "@/components/features/overview";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Overview",
  description: "Your career preparation at a glance.",
};

export default function OverviewPage() {
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-navy-950 px-6 py-7 text-white shadow-[var(--shadow-md)] sm:px-8 sm:py-8 lg:px-10 lg:py-9">
        <div
          aria-hidden
          className="bg-grid-navy pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom_right,black,transparent_75%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 -right-24 size-80 rounded-full bg-blue-600/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 left-1/4 size-64 rounded-full bg-purple-600/15 blur-3xl"
        />

        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="hidden size-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-blue-300 sm:flex">
              <LayoutDashboard className="size-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] text-white sm:text-[2.125rem]">
                Overview
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/70 sm:text-[15px]">
                Your saved results, score trend and shortcuts to every AI tool.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              className="h-10 border-transparent bg-white text-navy-900 shadow-[var(--shadow-md)] hover:border-transparent hover:bg-blue-50 hover:text-navy-900 active:bg-blue-100"
            >
              <Link href="/dashboard/resume-analyzer">
                <Sparkles className="text-primary" aria-hidden />
                Analyze my resume
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <Overview />
    </div>
  );
}
