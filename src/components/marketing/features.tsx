import Link from "next/link";
import { ArrowRight, BarChart3 } from "lucide-react";
import { RESULT_META, RESULT_TYPE_LIST } from "@/lib/result-meta";
import { cn } from "@/lib/utils";

const FEATURE_COPY: Record<string, string> = {
  RESUME_ANALYSIS:
    "Get an overall score, an ATS readability score, section-by-section feedback and the keywords your resume is missing.",
  JOB_MATCH:
    "Paste any job description to see matched skills, missing skills, keyword gaps and exact edits for that role.",
  RESUME_IMPROVEMENT:
    "Turn weak bullets and a generic summary into sharp, specific content with before/after views.",
  MOCK_INTERVIEW:
    "Answer role-specific questions one at a time. Get a score, specific feedback and a sample strong answer.",
  CAREER_ROADMAP:
    "Build a phased plan with skills, tasks, portfolio projects and milestones that fit your available time.",
};

export function Features() {
  return (
    <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2.5 text-xs font-semibold tracking-[0.16em] text-primary uppercase">
            <span aria-hidden className="h-px w-6 bg-primary/50" />
            Everything you need
          </p>
          <h2 className="mt-4 text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-navy-900 text-balance sm:text-4xl">
            Five AI tools that cover the whole job search
          </h2>
        </div>
        <p className="max-w-md text-base leading-relaxed text-muted-foreground lg:pb-1">
          Each tool focuses on one part of career preparation. Results are saved, so
          you can see your progress over time.
        </p>
      </div>

      <div id="tools" className="mt-12 grid scroll-mt-24 gap-4 sm:grid-cols-2 lg:grid-cols-12 lg:gap-5">
        {RESULT_TYPE_LIST.map((type) => {
          const meta = RESULT_META[type];
          const Icon = meta.icon;
          const featured = type === "RESUME_ANALYSIS";
          return (
            <Link
              key={type}
              href={meta.href}
              className={cn(
                "group relative flex flex-col overflow-hidden rounded-2xl p-6 transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
                featured
                  ? "border border-navy-800 bg-navy-950 text-white shadow-[var(--shadow-md)] hover:border-blue-500/40 sm:col-span-2 lg:col-span-6 lg:p-8"
                  : "border border-border/80 bg-card shadow-[var(--shadow-sm)] hover:border-primary/30 hover:shadow-[var(--shadow-md)] lg:col-span-3",
              )}
            >
              {featured ? (
                <>
                  <span
                    aria-hidden
                    className="bg-grid-navy pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom_right,black,transparent_75%)]"
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -top-20 -right-16 size-64 rounded-full bg-blue-600/25 blur-3xl"
                  />
                </>
              ) : null}

              <span
                className={cn(
                  "relative flex shrink-0 items-center justify-center",
                  featured
                    ? "size-12 rounded-xl border border-white/10 bg-white/[0.06] text-blue-300"
                    : cn("size-11 rounded-lg", meta.tone),
                )}
              >
                <Icon className="size-5" aria-hidden />
              </span>

              <h3
                className={cn(
                  "relative mt-5 font-semibold tracking-[-0.015em]",
                  featured ? "text-2xl text-white" : "text-lg text-navy-900",
                )}
              >
                {meta.label}
              </h3>
              <p
                className={cn(
                  "relative mt-3 flex-1 text-sm leading-relaxed",
                  featured ? "max-w-md text-white/70" : "text-muted-foreground",
                )}
              >
                {FEATURE_COPY[type]}
              </p>
              <span
                className={cn(
                  "relative mt-6 inline-flex items-center gap-1.5 text-sm font-semibold",
                  featured ? "text-blue-300" : "text-primary",
                )}
              >
                Open tool
                <ArrowRight
                  className="size-4 transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </span>
            </Link>
          );
        })}

        <div className="flex flex-col justify-center rounded-2xl border border-border/80 bg-[#eef3fb] p-6 sm:col-span-2 lg:col-span-6">
          <div className="flex items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-accent/15 bg-accent-soft text-accent-hover">
              <BarChart3 className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-semibold tracking-[-0.015em] text-navy-900">
                Results &amp; insights
              </h3>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Every analysis is stored with its scores. Review charts and a score trend to
                see what is improving.
              </p>
              <Link
                href="/dashboard/results"
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
              >
                Open results
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
