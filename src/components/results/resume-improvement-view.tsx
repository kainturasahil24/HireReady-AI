"use client";

import { ArrowRight, FileText, Lightbulb, Wand2 } from "lucide-react";
import {
  BulletList,
  ResultSection,
} from "@/components/results/result-parts";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/shared/copy-button";
import type { ResumeImprovementResult } from "@/lib/ai/schemas";

const TAG_LABELS: Record<string, string> = {
  grammar: "Grammar",
  action_verbs: "Action verbs",
  clarity: "Clarity",
  professional_tone: "Professional tone",
  job_customization: "Job fit",
};

export function ResumeImprovementView({ result }: { result: ResumeImprovementResult }) {
  return (
    <div className="space-y-5">
      <Alert variant="warning" title="AI-generated content">
        Every after-text below is AI-generated. Review it, edit it and accept
        only what is true. Your original resume is not changed.
      </Alert>

      <Alert variant="info" title="What changed">
        {result.summary}
      </Alert>

      <ResultSection
        title="Before and after suggestions"
        description="Each item was checked so it does not add new facts, numbers, skills or degrees."
        icon={Wand2}
      >
        {result.suggestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No safe suggestions could be generated. Try a longer resume.
          </p>
        ) : (
          <ul className="space-y-4">
            {result.suggestions.map((item, index) => (
              <li
                key={`${index}-${item.original.slice(0, 24)}`}
                className="rounded-xl border border-border p-4"
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{item.section}</Badge>
                  {item.tags.map((tag) => (
                    <Badge key={tag} variant="secondary">
                      {TAG_LABELS[tag] ?? tag}
                    </Badge>
                  ))}
                </div>
                <div className="grid gap-3 lg:grid-cols-[1fr_auto_1fr] lg:items-start">
                  <div className="rounded-lg bg-red-50/70 p-3">
                    <p className="text-[11px] font-semibold tracking-wide text-red-700 uppercase">
                      Before
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground line-through decoration-red-300">
                      {item.original}
                    </p>
                  </div>
                  <ArrowRight
                    className="mx-auto hidden size-4 text-muted-foreground lg:mt-10 lg:block"
                    aria-hidden
                  />
                  <div className="rounded-lg bg-emerald-50/70 p-3">
                    <p className="text-[11px] font-semibold tracking-wide text-emerald-700 uppercase">
                      After (AI)
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-foreground">
                      {item.improved}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">Why: </span>
                    {item.reason}
                  </p>
                  <CopyButton text={item.improved} size="sm" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </ResultSection>

      <ResultSection
        title="Stronger action verbs"
        description="Try one of these verbs in place of a weak phrase."
        icon={FileText}
      >
        {result.actionVerbSuggestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No action-verb suggestions were returned.
          </p>
        ) : (
          <ul className="space-y-3">
            {result.actionVerbSuggestions.map((item, index) => (
              <li key={`${index}-${item.phrase}`} className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{item.phrase}</span>
                  {" → "}
                  {item.strongerOptions.map((verb) => (
                    <span key={verb} className="mr-1 inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                      {verb}
                    </span>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        )}
      </ResultSection>

      <ResultSection title="Extra tips" icon={Lightbulb}>
        <BulletList items={result.tips} tone="purple" emptyText="No extra tips were returned." />
      </ResultSection>
    </div>
  );
}