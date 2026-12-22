"use client";

import {
  Briefcase,
  CheckCircle2,
  FileText,
  FileWarning,
  FolderKanban,
  GraduationCap,
  Heart,
  KeyRound,
  Lightbulb,
  PenLine,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import {
  BulletList,
  ChipList,
  ResultSection,
  SuggestionList,
} from "@/components/results/result-parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScoreGauge, scoreTone } from "@/components/shared/score-gauge";
import type { ResumeAnalysisResult } from "@/lib/ai/schemas";
import { ATS_DISCLAIMER } from "@/lib/resume/ats-score";
import { cn } from "@/lib/utils";

function dateRange(start: string | null, end: string | null): string | null {
  const parts = [start, end].filter((value): value is string => Boolean(value));
  return parts.length > 0 ? parts.join(" – ") : null;
}

export function ResumeAnalysisView({ result }: { result: ResumeAnalysisResult }) {
  const atsTone = scoreTone(result.atsScore);

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)]">
        <div className="grid gap-0 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="flex items-center justify-center gap-5 border-b border-border/70 bg-[#f8faff] p-5 sm:gap-6 sm:p-6 lg:border-r lg:border-b-0">
            <div className="flex flex-col items-center gap-2">
              <ScoreGauge score={result.atsScore} label="ATS estimate" />
              <span className={cn("rounded-md border border-transparent px-2.5 py-1 text-xs font-semibold", atsTone.bg)}>
                {atsTone.label} ATS fit
              </span>
            </div>
            <div className="h-20 w-px shrink-0 bg-border" aria-hidden />
            <div className="flex flex-col items-center gap-2">
              <ScoreGauge score={result.overallScore} label="AI review" size={108} />
              <span className="text-center text-xs font-medium text-muted-foreground">
                Overall quality (AI)
              </span>
            </div>
          </div>
          <div className="min-w-0 space-y-4 p-5 sm:p-6">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
                Candidate professional summary
              </p>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-navy-900">
                {result.professionalSummary}
              </p>
            </div>
            <div className="border-t border-border/70 pt-4">
              <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                Reviewer overview
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {result.summary}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="accent">
                <PenLine aria-hidden />
                {result.formattingSuggestions.length} formatting tips
              </Badge>
              <Badge variant="warning">
                <Lightbulb aria-hidden />
                {result.contentSuggestions.length} content tips
              </Badge>
              <Badge variant="outline">
                <KeyRound aria-hidden />
                {result.missingKeywords.length} keyword gaps
              </Badge>
            </div>
          </div>
        </div>
      </Card>

      <ResultSection
        title="ATS compatibility estimate"
        description={ATS_DISCLAIMER}
        icon={ShieldCheck}
      >
        <ul className="space-y-4">
          {result.atsBreakdown.map((item) => (
            <li key={item.id} className="rounded-xl border border-border/80 bg-[#fbfcff] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-navy-900">{item.label}</p>
                <span className="rounded-md border border-primary/10 bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary tabular-nums">
                  {item.earned}/{item.max} pts
                </span>
              </div>
              <Progress
                value={item.max > 0 ? (item.earned / item.max) * 100 : 0}
                className="mt-2.5"
              />
              <p className="mt-3 text-xs font-medium text-foreground/80">{item.detail}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-4 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          Total {result.atsScore} / 100. {ATS_DISCLAIMER}
        </p>
      </ResultSection>

      <div className="grid gap-5 lg:grid-cols-2">
        <ResultSection title="Technical skills" icon={Wrench}>
          <ChipList
            items={result.technicalSkills}
            variant="accent"
            emptyText="No technical skills were found in the resume."
          />
        </ResultSection>
        <ResultSection title="Soft skills" icon={Heart}>
          <ChipList
            items={result.softSkills}
            variant="secondary"
            emptyText="No soft skills were found in the resume."
          />
        </ResultSection>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ResultSection title="Strengths" icon={CheckCircle2}>
          <BulletList
            items={result.strengths}
            tone="green"
            emptyText="No clear strengths were identified."
          />
        </ResultSection>
        <ResultSection title="Weaknesses" icon={FileWarning}>
          <BulletList
            items={result.weaknesses}
            tone="amber"
            emptyText="No major weaknesses were identified."
          />
        </ResultSection>
      </div>

      <ResultSection
        title="Formatting suggestions"
        description="Layout, headings, length and ATS readability."
        icon={PenLine}
      >
        <SuggestionList
          items={result.formattingSuggestions}
          emptyText="No formatting suggestions were returned."
        />
      </ResultSection>

      <ResultSection
        title="Content suggestions"
        description="Wording, evidence, impact and clarity."
        icon={Lightbulb}
      >
        <SuggestionList
          items={result.contentSuggestions}
          emptyText="No content suggestions were returned."
        />
      </ResultSection>

      <ResultSection
        title="Content from your resume"
        description="These details come only from your resume text. HireReady AI does not add experience."
        icon={FileText}
      >
        <div className="space-y-5">
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <span className="flex size-6 items-center justify-center rounded-md bg-primary-soft text-primary">
                <Briefcase className="size-3.5" aria-hidden />
              </span>
              Work experience
            </p>
            {result.workExperience.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No work experience was found in the resume.
              </p>
            ) : (
              <ul className="space-y-3">
                {result.workExperience.map((item, index) => {
                  const dates = dateRange(item.startDate, item.endDate);
                  return (
                    <li
                      key={`${index}-${item.company}-${item.role}`}
                      className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="text-sm font-semibold">{item.role}</p>
                        {dates ? (
                          <p className="text-xs font-medium text-muted-foreground">{dates}</p>
                        ) : null}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {[item.company, item.location].filter(Boolean).join(" · ")}
                      </p>
                      {item.highlights.length > 0 ? (
                        <div className="mt-2.5">
                          <BulletList items={item.highlights} tone="blue" />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                <span className="flex size-6 items-center justify-center rounded-md bg-primary-soft text-primary">
                  <GraduationCap className="size-3.5" aria-hidden />
                </span>
                Education
              </p>
              {result.education.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No education details were found in the resume.
                </p>
              ) : (
                <ul className="space-y-3">
                  {result.education.map((item, index) => {
                    const dates = dateRange(item.startDate, item.endDate);
                    const qualification = [item.degree, item.fieldOfStudy]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li
                        key={`${index}-${item.institution}`}
                        className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
                      >
                        <p className="text-sm font-semibold">{item.institution}</p>
                        {qualification ? (
                          <p className="text-sm text-muted-foreground">{qualification}</p>
                        ) : null}
                        {dates ? (
                          <p className="mt-1 text-xs font-medium text-muted-foreground">{dates}</p>
                        ) : null}
                        {item.details ? (
                          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                            {item.details}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                <span className="flex size-6 items-center justify-center rounded-md bg-primary-soft text-primary">
                  <FolderKanban className="size-3.5" aria-hidden />
                </span>
                Projects
              </p>
              {result.projects.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No projects were found in the resume.
                </p>
              ) : (
                <ul className="space-y-3">
                  {result.projects.map((item, index) => (
                    <li
                      key={`${index}-${item.name}`}
                      className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
                    >
                      <p className="text-sm font-semibold">{item.name}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                      {item.technologies.length > 0 ? (
                        <div className="mt-2.5">
                          <ChipList items={item.technologies} variant="secondary" />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </ResultSection>

      <ResultSection
        title="Missing keywords"
        description="Add the ones you truly have. Never add skills you cannot defend in an interview."
        icon={KeyRound}
      >
        <ChipList
          items={result.missingKeywords}
          variant="warning"
          emptyText="No important keyword gaps were found."
        />
      </ResultSection>
    </div>
  );
}

export function AnalysisNotice() {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-border/80 bg-card px-4 py-3 text-xs leading-relaxed text-muted-foreground shadow-[var(--shadow-sm)]">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <span>
        The overall score is an AI estimate. The ATS compatibility score is a HireReady
        heuristic checklist, not any company&apos;s proprietary ATS. Use both to guide
        edits, not as a guarantee.
      </span>
    </p>
  );
}
