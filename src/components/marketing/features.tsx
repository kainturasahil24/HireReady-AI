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
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">
          Everything you need
        </p>
        <h2 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 text-balance sm:text-4xl">
          Five AI tools that cover the whole job search
        </h2>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Each tool focuses on one part of career preparation. Results are saved, so
          you can see your progress over time.
        </p>
      </div>

      <div id="tools" className="mt-14 grid scroll-mt-24 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {RESULT_TYPE_LIST.map((type) => {
          const meta = RESULT_META[type];
          const Icon = meta.icon;
          const featured = type === "RESUME_ANALYSIS";
          return (
            <Link
              key={type}
              href={meta.href}
              className={cn(
                "group relative flex flex-col rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)] transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-[var(--shadow-float)]",
                featured && "bg-gradient-to-br from-navy-900 to-navy-800 text-white sm:col-span-2 lg:col-span-1",
              )}
            >
              <span
                className={cn(
                  "flex size-11 items-center justify-center rounded-xl",
                  featured
                    ? "bg-white/10 text-blue-300"
                    : "bg-gradient-to-br from-primary/10 to-accent/15 text-primary",
                )}
              >
                <Icon className="size-5" aria-hidden />
              </span>
              <h3
                className={cn(
                  "mt-5 text-lg font-semibold tracking-tight",
                  featured ? "text-white" : "text-navy-900",
                )}
              >
                {meta.label}
              </h3>
              <p
                className={cn(
                  "mt-2 flex-1 text-sm leading-relaxed",
                  featured ? "text-white/70" : "text-muted-foreground",
                )}
              >
                {FEATURE_COPY[type]}
              </p>
              <span
                className={cn(
                  "mt-5 inline-flex items-center gap-1.5 text-sm font-semibold",
                  featured ? "text-blue-300" : "text-primary",
                )}
              >
                Open tool
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </span>
            </Link>
          );
        })}

        <div className="flex flex-col rounded-2xl border border-dashed border-border bg-muted/40 p-6">
          <span className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/15 to-purple-500/15 text-accent">
            <BarChart3 className="size-5" aria-hidden />
          </span>
          <h3 className="mt-5 text-lg font-semibold tracking-tight text-navy-900">
            Results &amp; insights
          </h3>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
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
    </section>
  );
}
