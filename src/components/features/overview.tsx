"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Clock,
  Gauge,
  History,
  MessagesSquare,
  Route,
  Sparkles,
  Trophy,
} from "lucide-react";
import { ScoreTrendChart } from "@/components/results/charts";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageSkeleton } from "@/components/shared/loading-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { ResultsListResponse } from "@/lib/api-types";
import { RESULT_META } from "@/lib/result-meta";
import { cn, formatDate } from "@/lib/utils";

type LoadError = { message: string; code?: string };

const STEPS = [
  {
    icon: Sparkles,
    title: "Run an AI workflow",
    body: "Paste your resume text or a job description in one of the five AI tools.",
    href: "/dashboard/resume-analyzer",
    cta: "Open Resume Analyzer",
  },
  {
    icon: History,
    title: "Review your results",
    body: "Every saved analysis appears in Results with scores, charts and next steps.",
    href: "/dashboard/results",
    cta: "Open Results",
  },
  {
    icon: BarChart3,
    title: "Track your progress",
    body: "Use the score trend to see how your resume and interview answers improve.",
    href: "/dashboard/results",
    cta: "See score trend",
  },
];

const STAT_TONES = {
  primary: {
    tile: "border-primary/15 bg-primary-soft text-primary",
    dot: "bg-primary",
  },
  accent: {
    tile: "border-accent/15 bg-accent-soft text-accent-hover",
    dot: "bg-accent",
  },
  success: {
    tile: "border-success/15 bg-success-bg text-success-text",
    dot: "bg-success",
  },
  warning: {
    tile: "border-warning/20 bg-warning-bg text-warning-text",
    dot: "bg-warning",
  },
} as const;

export function Overview() {
  const [data, setData] = React.useState<ResultsListResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<LoadError | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<ResultsListResponse>("/api/results?limit=8");
      setData(result);
    } catch (caught) {
      setData(null);
      setError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await apiFetch<ResultsListResponse>("/api/results?limit=8");
        if (!active) return;
        setData(result);
        setError(null);
      } catch (caught) {
        if (!active) return;
        setData(null);
        setError({
          message: errorMessage(caught),
          code: caught instanceof ApiRequestError ? caught.code : undefined,
        });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <PageSkeleton />;

  const items = data?.items ?? [];
  const overview = data?.overview;
  const scored = [...items]
    .filter((item) => item.score !== null)
    .reverse()
    .map((item) => ({
      label: formatDate(item.createdAt).split(",")[0],
      score: item.score ?? 0,
    }));

  const stats = [
    {
      label: "Saved results",
      value: overview ? overview.total.toLocaleString() : "—",
      hint: "All AI workflows",
      icon: History,
      tone: "primary",
    },
    {
      label: "Average score",
      value: overview?.averageScore != null ? `${overview.averageScore}/100` : "—",
      hint: "Across scored results",
      icon: Gauge,
      tone: "accent",
    },
    {
      label: "Mock interviews",
      value: overview ? overview.counts.MOCK_INTERVIEW.toLocaleString() : "—",
      hint: "Practice sessions finished",
      icon: MessagesSquare,
      tone: "success",
    },
    {
      label: "Career roadmaps",
      value: overview ? overview.counts.CAREER_ROADMAP.toLocaleString() : "—",
      hint: "Plans generated",
      icon: Route,
      tone: "warning",
    },
  ] as const;

  return (
    <div className="space-y-6">
      {error ? (
        <div className="space-y-3">
          <ErrorState
            title="Your saved results could not be loaded"
            message={error.message}
            code={error.code}
            onRetry={() => void load()}
          />
          {error.code === "DATABASE_NOT_CONFIGURED" ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Add{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">DATABASE_URL</code>{" "}
              to{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">.env.local</code>,
              then run{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">npx prisma migrate dev</code>.
              You can still use every AI tool without the database, but results will not be saved.
            </p>
          ) : null}
        </div>
      ) : null}

      <Card className="overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)]">
        <div className="grid gap-px bg-border/80 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            const tone = STAT_TONES[stat.tone];
            return (
              <div key={stat.label} className="bg-card p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <p className="pt-1 text-xs leading-4 font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    {stat.label}
                  </p>
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-lg border",
                      tone.tile,
                    )}
                  >
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                </div>
                <p className="mt-4 text-[2rem] leading-none font-semibold tracking-[-0.035em] text-navy-900 tabular-nums">
                  {stat.value}
                </p>
                <p className="mt-2.5 flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
                  <span className={cn("size-1.5 shrink-0 rounded-full", tone.dot)} aria-hidden />
                  {stat.hint}
                </p>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="flex flex-col overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)] lg:col-span-7">
          <CardHeader className="flex-row items-start justify-between gap-4 border-b border-border/70 pb-5">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary-soft text-primary">
                  <Trophy className="size-4" aria-hidden />
                </span>
                Score trend
              </CardTitle>
              <CardDescription className="mt-1.5">
                Scores from your most recent saved results. Higher is better.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center pt-5 sm:pb-6">
            {scored.length >= 2 ? (
              <ScoreTrendChart data={scored} />
            ) : (
              <div className="relative overflow-hidden rounded-xl border border-dashed border-border-strong bg-[#f8faff] px-5 py-6 sm:px-7 sm:py-7">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,transparent_23px,rgb(11_20_40/0.045)_24px)] bg-[length:100%_24px]"
                />
                <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-primary/10 bg-card text-primary shadow-[var(--shadow-sm)]">
                    <BarChart3 className="size-6" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-navy-900">
                      Not enough data for a trend yet
                    </h3>
                    <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
                      Run at least two scored analyses (resume analysis, job match or mock
                      interview). They will show up here as a trend line.
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Button asChild variant="accent" size="sm" className="h-9 px-3.5">
                      <Link href="/dashboard/resume-analyzer">
                        <Sparkles aria-hidden />
                        Analyze a resume
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="relative flex flex-col overflow-hidden rounded-2xl border-navy-800 bg-navy-950 text-white shadow-[var(--shadow-md)] lg:col-span-5">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgb(29_78_216/0.22),transparent_58%)]"
          />
          <div className="relative flex flex-1 flex-col">
            <CardHeader className="pb-4">
              <CardTitle className="text-white">How it works</CardTitle>
              <CardDescription className="text-white/65">
                Three steps from input to a better application.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 pt-2 sm:pb-6">
              <ol className="relative space-y-6">
                <span
                  aria-hidden
                  className="absolute top-7 bottom-7 left-4 w-px -translate-x-1/2 bg-gradient-to-b from-blue-400/50 via-white/15 to-transparent"
                />
                {STEPS.map((step, index) => {
                  const Icon = step.icon;
                  return (
                    <li key={step.title} className="relative flex gap-4">
                      <div className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-lg border border-blue-400/25 bg-navy-900 text-blue-300 shadow-[0_0_0_4px_var(--navy-950)]">
                        <Icon className="size-4" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug font-semibold text-white">
                          {index + 1}. {step.title}
                        </p>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-white/65">
                          {step.body}
                        </p>
                        <Link
                          href={step.href}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-300 underline-offset-2 transition-colors hover:text-blue-200 hover:underline"
                        >
                          {step.cta}
                          <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)]">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-5">
          <div>
            <CardTitle>Recent results</CardTitle>
            <CardDescription className="mt-1">
              Your latest saved analyses, newest first.
            </CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/results">
              View all
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-2 sm:px-4 sm:pb-4">
          {items.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No saved results yet"
              description="Run your first analysis to see it here. It takes about 15 seconds."
              className="border-0 bg-transparent py-8"
              action={
                <Button asChild variant="accent" size="sm">
                  <Link href="/dashboard/resume-analyzer">
                    <Sparkles aria-hidden />
                    Start with your resume
                  </Link>
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border/80">
              {items.map((item) => {
                const meta = RESULT_META[item.type];
                const Icon = meta.icon;
                return (
                  <li key={item.id}>
                    <Link
                      href={`/dashboard/results/${item.id}`}
                      className="group flex items-center gap-3 rounded-lg px-3 py-3 transition-colors hover:bg-muted/60"
                    >
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", meta.tone)}>
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium group-hover:text-primary">
                          {item.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {meta.label} · {formatDate(item.createdAt)}
                        </span>
                      </span>
                      {item.score !== null ? (
                        <Badge variant={item.score >= 70 ? "success" : item.score >= 50 ? "warning" : "destructive"}>
                          {item.score}/100
                        </Badge>
                      ) : null}
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
