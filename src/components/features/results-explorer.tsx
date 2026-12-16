"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, Filter } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { ResultsListResponse } from "@/lib/api-types";
import { RESULT_META, RESULT_TYPE_LIST } from "@/lib/result-meta";
import { cn, formatDate } from "@/lib/utils";
import type { AnalysisTypeValue } from "@/lib/validations/schemas";

type FilterValue = "ALL" | AnalysisTypeValue;

type LoadError = { message: string; code?: string };

export function ResultsExplorer() {
  const [filter, setFilter] = React.useState<FilterValue>("ALL");
  const [data, setData] = React.useState<ResultsListResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<LoadError | null>(null);
  const requestId = React.useRef(0);

  const load = React.useCallback(async (activeFilter: FilterValue) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const query = activeFilter === "ALL" ? "?limit=50" : `?type=${activeFilter}&limit=50`;
      const result = await apiFetch<ResultsListResponse>(`/api/results${query}`);
      if (id !== requestId.current) return;
      setData(result);
    } catch (caught) {
      if (id !== requestId.current) return;
      setData(null);
      setError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const query =
          filter === "ALL" ? "?limit=50" : `?type=${filter}&limit=50`;
        const result = await apiFetch<ResultsListResponse>(`/api/results${query}`);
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
  }, [filter]);

  const items = data?.items ?? [];

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          className="min-w-0"
          value={filter}
          onValueChange={(value) => {
            const next = value as FilterValue;
            if (next === filter) return;
            setLoading(true);
            setError(null);
            setFilter(next);
          }}
        >
          <TabsList aria-label="Filter results by type">
            <TabsTrigger value="ALL">All</TabsTrigger>
            {RESULT_TYPE_LIST.map((type) => {
              const meta = RESULT_META[type];
              const Icon = meta.icon;
              return (
                <TabsTrigger key={type} value={type}>
                  <Icon className="size-3.5" aria-hidden />
                  <span className="hidden sm:inline">{meta.label}</span>
                  <span className="sm:hidden">{meta.label.split(" ")[0]}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        {data ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Filter className="size-3.5" aria-hidden />
            {items.length} result{items.length === 1 ? "" : "s"} shown
          </p>
        ) : null}
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading results">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-start gap-3">
                <Skeleton className="size-10 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {!loading && error ? (
        <div className="space-y-3">
          <ErrorState
            title="Results could not be loaded"
            message={error.message}
            code={error.code}
            onRetry={() => void load(filter)}
          />
          {error.code === "DATABASE_NOT_CONFIGURED" ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Saved results need PostgreSQL. Add{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">DATABASE_URL</code>{" "}
              to{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">.env.local</code>{" "}
              and run{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">npx prisma migrate dev</code>.
            </p>
          ) : null}
        </div>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title={filter === "ALL" ? "No results saved yet" : "No results of this type yet"}
          description={
            filter === "ALL"
              ? "Completed analyses are stored here automatically. Run your first workflow to fill this page."
              : "Run this workflow once and its result will appear here."
          }
          action={
            <Button asChild variant="accent" size="sm">
              <Link
                href={filter === "ALL" ? "/dashboard/resume-analyzer" : RESULT_META[filter].href}
              >
                {filter === "ALL" ? "Analyze a resume" : `Open ${RESULT_META[filter].label}`}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          }
        />
      ) : null}

      {!loading && !error && items.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const meta = RESULT_META[item.type];
            const Icon = meta.icon;
            return (
              <Card key={item.id} className="transition-shadow hover:shadow-[var(--shadow-float)]">
                <CardContent className="p-5">
                  <div className="flex items-start gap-3">
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{meta.label}</Badge>
                        {item.score !== null ? (
                          <Badge variant={item.score >= 70 ? "success" : item.score >= 50 ? "warning" : "destructive"}>
                            {item.score}/100
                          </Badge>
                        ) : null}
                      </div>
                      <h3 className="mt-2 truncate text-sm font-semibold">{item.title}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDate(item.createdAt)}
                      </p>
                      <Button asChild variant="link" size="sm" className="mt-2 text-xs">
                        <Link href={`/dashboard/results/${item.id}`}>
                          View result
                          <ArrowRight aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
