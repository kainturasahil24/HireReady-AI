"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { ResultRenderer } from "@/components/results/result-renderer";
import { ErrorState } from "@/components/shared/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { AnalysisDetail } from "@/lib/api-types";
import { RESULT_META } from "@/lib/result-meta";
import { cn, formatDate } from "@/lib/utils";

type LoadError = { message: string; code?: string };

export function ResultDetail({ id }: { id: string }) {
  const [data, setData] = React.useState<AnalysisDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<LoadError | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<AnalysisDetail>(`/api/results/${encodeURIComponent(id)}`);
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
  }, [id]);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await apiFetch<AnalysisDetail>(
          `/api/results/${encodeURIComponent(id)}`,
        );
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
  }, [id]);

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/dashboard/results">
          <ArrowLeft aria-hidden />
          Back to results
        </Link>
      </Button>

      {loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading result">
          <Card>
            <CardContent className="flex items-center gap-4 p-6">
              <Skeleton className="size-12 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-64 max-w-full" />
                <Skeleton className="h-3.5 w-40" />
              </div>
            </CardContent>
          </Card>
          <Skeleton className="h-48 rounded-xl" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        </div>
      ) : null}

      {!loading && error ? (
        <div className="space-y-4">
          <ErrorState
            title={error.code === "NOT_FOUND" ? "Result not found" : "Result could not be loaded"}
            message={error.message}
            code={error.code}
            onRetry={error.code === "NOT_FOUND" ? undefined : () => void load()}
          />
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/results">
              <ArrowLeft aria-hidden />
              Back to results
            </Link>
          </Button>
        </div>
      ) : null}

      {!loading && !error && data ? (
        <>
          <Card className="overflow-hidden">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="flex min-w-0 items-center gap-4">
                {(() => {
                  const meta = RESULT_META[data.type];
                  const Icon = meta.icon;
                  return (
                    <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
                      <Icon className="size-6" aria-hidden />
                    </span>
                  );
                })()}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{RESULT_META[data.type].label}</Badge>
                    {data.score !== null ? (
                      <Badge variant={data.score >= 70 ? "success" : data.score >= 50 ? "warning" : "destructive"}>
                        {data.score}/100
                      </Badge>
                    ) : null}
                  </div>
                  <h1 className="mt-1.5 truncate text-lg font-bold tracking-tight text-navy-900 sm:text-xl">
                    {data.title}
                  </h1>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Saved on {formatDate(data.createdAt)}
                  </p>
                </div>
              </div>
              <Button asChild variant="accent" size="sm" className="shrink-0">
                <Link href={RESULT_META[data.type].href}>
                  <RotateCcw aria-hidden />
                  Run again
                </Link>
              </Button>
            </CardContent>
          </Card>

          <ResultRenderer type={data.type} result={data.result} />
        </>
      ) : null}
    </div>
  );
}
