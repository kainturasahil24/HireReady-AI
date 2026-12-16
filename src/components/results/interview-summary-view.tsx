"use client";

import { CheckCircle2, MessageSquareQuote, TrendingUp, AlertTriangle, BookOpen } from "lucide-react";
import {
  BulletList,
  ResultSection,
} from "@/components/results/result-parts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ScoreGauge } from "@/components/shared/score-gauge";
import type { InterviewSessionResult } from "@/lib/ai/schemas";

export function InterviewSummaryView({ result }: { result: InterviewSessionResult }) {
  const average =
    result.averageScore ??
    Math.round(
      result.history.length
        ? result.scores.reduce((sum, value) => sum + value, 0) / result.scores.length
        : 0,
    );

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="grid gap-6 p-5 sm:p-6 md:grid-cols-[auto_1fr] md:items-center">
          <ScoreGauge score={average} label="Overall" />
          <div className="min-w-0 md:border-l md:border-border md:pl-6">
            <div className="flex flex-wrap gap-2">
              <Badge variant="default">{result.role}</Badge>
              <Badge variant="secondary" className="capitalize">{result.difficulty} difficulty</Badge>
              <Badge variant="accent" className="capitalize">{result.interviewType} interview</Badge>
            </div>
            <p className="mt-3 text-[0.95rem] leading-relaxed">
              {result.finalSummary ?? "The interview did not return a final summary."}
            </p>
          </div>
        </CardContent>
      </Card>

      {result.topicPerformance.length > 0 ? (
        <ResultSection
          title="Topic-wise performance"
          description="How you did on each topic."
          icon={TrendingUp}
        >
          <div className="space-y-3">
            {result.topicPerformance.map((topic, index) => (
              <div key={index} className="rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold">{topic.topic}</p>
                  <Badge variant={topic.score >= 70 ? "success" : topic.score >= 50 ? "warning" : "destructive"}>
                    {topic.score}/100
                  </Badge>
                </div>
                {topic.note ? (
                  <p className="mt-1 text-xs text-muted-foreground">{topic.note}</p>
                ) : null}
              </div>
            ))}
          </div>
        </ResultSection>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <ResultSection title="Strengths" description="What you did well." icon={CheckCircle2}>
          <BulletList items={result.strengths} tone="green" emptyText="None recorded." />
        </ResultSection>
        <ResultSection title="Weaknesses" description="What to improve." icon={AlertTriangle}>
          <BulletList items={result.weaknesses} tone="amber" emptyText="None recorded." />
        </ResultSection>
      </div>

      {result.recommendedTopics.length > 0 ? (
        <ResultSection
          title="Recommended preparation topics"
          description="Focus on these before your next interview."
          icon={BookOpen}
        >
          <BulletList items={result.recommendedTopics} tone="blue" emptyText="None recorded." />
        </ResultSection>
      ) : null}

      <ResultSection
        title="Answers and feedback"
        description="Each question, your answer, and the interviewer's evaluation."
        icon={MessageSquareQuote}
      >
        <ol className="space-y-4">
          {result.history.map((item, index) => {
            const evaluation = result.evaluations[index];
            return (
              <li key={index} className="rounded-xl border border-border p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold">
                    {index + 1}. {item.question}
                  </p>
                  {evaluation ? (
                    <Badge variant={evaluation.score >= 70 ? "success" : "warning"}>
                      {evaluation.score}/100
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-3 rounded-lg bg-muted/50 p-3">
                  <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    Your answer
                  </p>
                  <p className="mt-1 text-sm leading-relaxed">{item.answer}</p>
                </div>
                {evaluation ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="size-3.5" aria-hidden /> Correct points
                      </p>
                      <BulletList items={evaluation.strengths} tone="green" emptyText="None recorded." />
                    </div>
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                        <TrendingUp className="size-3.5" aria-hidden /> Missing concepts
                      </p>
                      <BulletList items={evaluation.missingConcepts ?? []} tone="amber" emptyText="None recorded." />
                    </div>
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-700">
                        <AlertTriangle className="size-3.5" aria-hidden /> Mistakes
                      </p>
                      <BulletList items={evaluation.mistakes ?? []} tone="red" emptyText="None recorded." />
                    </div>
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                        <TrendingUp className="size-3.5" aria-hidden /> Improvement advice
                      </p>
                      <BulletList items={evaluation.improvements} tone="blue" emptyText="None recorded." />
                    </div>
                    <div className="sm:col-span-2 rounded-lg border border-blue-100 bg-blue-50/60 p-3">
                      <p className="text-[11px] font-semibold tracking-wide text-blue-700 uppercase">
                        Suggested answer
                      </p>
                      <p className="mt-1 text-sm leading-relaxed">{evaluation.modelAnswer}</p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted-foreground">
                    No evaluation was stored for this answer.
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </ResultSection>
    </div>
  );
}
