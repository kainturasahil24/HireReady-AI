"use client";

import {
  Briefcase,
  CheckCircle2,
  FolderKanban,
  ListChecks,
  ShieldCheck,
  Target,
  XCircle,
} from "lucide-react";
import { SkillGapChart } from "@/components/results/charts";
import {
  ResultSection,
  SuggestionList,
} from "@/components/results/result-parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScoreGauge, scoreTone } from "@/components/shared/score-gauge";
import type { JobMatchResult, JobMatchSkill } from "@/lib/ai/schemas";
import {
  JOB_MATCH_DISCLAIMER,
  SEMANTIC_RELEVANCE_WEIGHT,
  SKILL_COVERAGE_WEIGHT,
} from "@/lib/jobs/constants";
import { cn } from "@/lib/utils";

function SkillChipList({
  skills,
  status,
  emptyText,
}: {
  skills: JobMatchSkill[];
  status: "matched" | "missing";
  emptyText: string;
}) {
  if (skills.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {skills.map((skill) => {
        const isRequired = skill.importance === "required";
        const variant =
          status === "matched"
            ? "success"
            : isRequired
              ? "destructive"
              : "warning";
        return (
          <li key={`${skill.importance}-${skill.name}`}>
            <Badge variant={variant} className="gap-1.5 px-3 py-1 text-[13px] font-normal">
              <span className="font-semibold">{skill.name}</span>
              <span className="opacity-70">· {isRequired ? "Required" : "Preferred"}</span>
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}

export function JobMatchView({ result }: { result: JobMatchResult }) {
  const tone = scoreTone(result.matchPercentage);
  const totalSkills = result.requiredSkills.length + result.preferredSkills.length;

  const matchedRequired = result.matchedSkills.filter((s) => s.importance === "required").length;
  const matchedPreferred = result.matchedSkills.filter((s) => s.importance === "preferred").length;
  const missingRequired = result.missingSkills.filter((s) => s.importance === "required").length;
  const missingPreferred = result.missingSkills.filter((s) => s.importance === "preferred").length;

  const matchedNames = new Set(result.matchedSkills.map((skill) => skill.name));

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)]">
        <div className="grid gap-0 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="flex flex-col items-center justify-center gap-2 border-b border-border/70 bg-[#f8faff] p-5 sm:p-6 lg:border-r lg:border-b-0">
            <ScoreGauge score={result.matchPercentage} label="Match" />
            <span className={cn("rounded-md border border-transparent px-2.5 py-1 text-xs font-semibold", tone.bg)}>
              {tone.label} fit
            </span>
          </div>
          <div className="min-w-0 p-5 sm:p-6">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
              What this match means
            </p>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-navy-900">{result.summary}</p>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border/80 bg-[#fbfcff] p-4">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <span className="font-semibold text-navy-900">
                    Skill coverage · {SKILL_COVERAGE_WEIGHT}% of the score
                  </span>
                  <span className="font-bold text-navy-900 tabular-nums">{result.skillCoverage}%</span>
                </div>
                <Progress value={result.skillCoverage} className="mt-2" />
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Matched skills divided by all skills found in the job description. Required
                  skills count twice.
                </p>
              </div>
              <div className="rounded-xl border border-border/80 bg-[#fbfcff] p-4">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <span className="font-semibold text-navy-900">
                    AI relevance review · {SEMANTIC_RELEVANCE_WEIGHT}% of the score
                  </span>
                  <span className="font-bold text-navy-900 tabular-nums">{result.semanticRelevance}%</span>
                </div>
                <Progress value={result.semanticRelevance} className="mt-2" />
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Gemini&apos;s review of your experience, projects and overall fit for this
                  job.
                </p>
              </div>
            </div>
            <p className="mt-3 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {totalSkills > 0
                ? `Match % = ${SKILL_COVERAGE_WEIGHT}% skill coverage + ${SEMANTIC_RELEVANCE_WEIGHT}% AI relevance.`
                : "The job description did not list clear skills, so the match uses AI relevance only."}
            </p>
          </div>
        </div>
      </Card>

      <ResultSection
        title="Skill gap"
        description="A simple picture of the skills the job asks for and the skills your resume shows."
        icon={Target}
      >
        {totalSkills === 0 ? (
          <p className="text-sm text-muted-foreground">
            No clear skills were found in the job description. Add the full job post for a
            skill-by-skill match.
          </p>
        ) : (
          <>
            <div className="rounded-xl border border-border/80 bg-[#fbfcff] p-3 sm:p-4">
              <SkillGapChart
                requiredMatched={matchedRequired}
                requiredMissing={missingRequired}
                preferredMatched={matchedPreferred}
                preferredMissing={missingPreferred}
              />
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border/80 bg-[#fbfcff] p-4">
                <p className="text-sm font-semibold text-navy-900">
                  Required by the job{" "}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    ({result.requiredSkills.length})
                  </span>
                </p>
                {result.requiredSkills.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No required skills were found in the job description.
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {result.requiredSkills.map((name) => {
                      const found = matchedNames.has(name);
                      return (
                        <li key={name}>
                          <Badge
                            variant={found ? "success" : "destructive"}
                            className="px-2.5 py-1 text-[12.5px] font-normal"
                          >
                            {found ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
                            {name}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <div className="rounded-xl border border-border/80 bg-[#fbfcff] p-4">
                <p className="text-sm font-semibold text-navy-900">
                  Preferred by the job{" "}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    ({result.preferredSkills.length})
                  </span>
                </p>
                {result.preferredSkills.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    The job description does not list any preferred skills.
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {result.preferredSkills.map((name) => {
                      const found = matchedNames.has(name);
                      return (
                        <li key={name}>
                          <Badge
                            variant={found ? "success" : "warning"}
                            className="px-2.5 py-1 text-[12.5px] font-normal"
                          >
                            {found ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
                            {name}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </ResultSection>

      <div className="grid gap-5 lg:grid-cols-2">
        <ResultSection
          title="Matched skills"
          description="Skills from the job that are clearly written in your resume."
          icon={CheckCircle2}
        >
          <SkillChipList
            skills={result.matchedSkills}
            status="matched"
            emptyText="No skills from the job description were found in your resume yet."
          />
        </ResultSection>
        <ResultSection
          title="Missing skills"
          description="The job asks for these, but your resume text does not show them. Add them only if you truly have them. Otherwise, plan to learn them."
          icon={XCircle}
        >
          <SkillChipList
            skills={result.missingSkills}
            status="missing"
            emptyText="Your resume shows every skill found in this job description."
          />
        </ResultSection>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ResultSection
          title="Relevant experience"
          description="Roles from your resume that connect to this job. The note explains why each one matters."
          icon={Briefcase}
        >
          {result.relevantExperience.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No relevant work experience was found in your resume for this job. Your
              projects and skills still count.
            </p>
          ) : (
            <ul className="space-y-3">
              {result.relevantExperience.map((item, index) => (
                <li
                  key={`${index}-${item.title}`}
                  className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
                >
                  <p className="text-sm font-semibold">{item.title}</p>
                  {item.company ? (
                    <p className="text-xs font-medium text-muted-foreground">{item.company}</p>
                  ) : null}
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {item.whyRelevant}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ResultSection>

        <ResultSection
          title="Relevant projects"
          description="Projects from your resume that show the skills this job needs."
          icon={FolderKanban}
        >
          {result.relevantProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No relevant projects were found in your resume for this job.
            </p>
          ) : (
            <ul className="space-y-3">
              {result.relevantProjects.map((item, index) => (
                <li
                  key={`${index}-${item.name}`}
                  className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
                >
                  <p className="text-sm font-semibold">{item.name}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {item.whyRelevant}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ResultSection>
      </div>

      <ResultSection
        title="Job-specific recommendations"
        description="Edits that make this resume stronger for this job. Start with the high priority items."
        icon={ListChecks}
      >
        <SuggestionList
          items={result.recommendations}
          emptyText="No recommendations were returned."
        />
      </ResultSection>

      <p className="flex items-start gap-2 rounded-xl border border-border/80 bg-card px-4 py-3 text-xs leading-relaxed text-muted-foreground shadow-[var(--shadow-sm)]">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>{JOB_MATCH_DISCLAIMER}</span>
      </p>
    </div>
  );
}
