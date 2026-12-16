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
      tone: "from-blue-500 to-indigo-600",
    },
    {
      label: "Average score",
      value: overview?.averageScore != null ? `${overview.averageScore}/100` : "—",
      hint: "Across scored results",
      icon: Gauge,
      tone: "from-indigo-500 to-purple-600",
    },
    {
      label: "Mock interviews",
      value: overview ? overview.counts.MOCK_INTERVIEW.toLocaleString() : "—",
      hint: "Practice sessions finished",
      icon: MessagesSquare,
      tone: "from-emerald-500 to-teal-600",
    },
    {
      label: "Career roadmaps",
      value: overview ? overview.counts.CAREER_ROADMAP.toLocaleString() : "—",
      hint: "Plans generated",
      icon: Route,
      tone: "from-amber-500 to-orange-600",
    },
  ];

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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardContent className="flex items-start justify-between gap-3 p-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-muted-foreground">{stat.label}</p>
                  <p className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900">
                    {stat.value}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{stat.hint}</p>
                </div>
                <div
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm",
                    stat.tone,
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="size-[18px] text-primary" aria-hidden />
              Score trend
            </CardTitle>
            <CardDescription>
              Scores from your most recent saved results. Higher is better.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {scored.length >= 2 ? (
              <ScoreTrendChart data={scored} />
            ) : (
              <EmptyState
                icon={BarChart3}
                title="Not enough data for a trend yet"
                description="Run at least two scored analyses (resume analysis, job match or mock interview). They will show up here as a trend line."
                className="py-10"
                action={
                  <Button asChild variant="accent" size="sm">
                    <Link href="/dashboard/resume-analyzer">
                      <Sparkles aria-hidden />
                      Analyze a resume
                    </Link>
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How it works</CardTitle>
            <CardDescription>Three steps from input to a better application.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="flex gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {index + 1}. {step.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                    <Link
                      href={step.href}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      {step.cta}
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Recent results</CardTitle>
            <CardDescription>Your latest saved analyses, newest first.</CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/results">
              View all
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No saved results yet"
              description="Run your first analysis to see it here. It takes about 15 seconds."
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
            <ul className="divide-y divide-border">
              {items.map((item) => {
                const meta = RESULT_META[item.type];
                const Icon = meta.icon;
                return (
                  <li key={item.id}>
                    <Link
                      href={`/dashboard/results/${item.id}`}
                      className="group flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60"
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
