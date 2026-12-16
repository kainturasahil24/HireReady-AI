"use client";

import { CheckCircle2, Flag, FolderKanban, Lightbulb, ListTodo } from "lucide-react";
import {
  BulletList,
  ChipList,
  ResultSection,
} from "@/components/results/result-parts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { RoadmapResult } from "@/lib/ai/schemas";

export function RoadmapView({ result }: { result: RoadmapResult }) {
  return (
    <div className="space-y-5">
      {result.skillPlan && result.skillPlan.length > 0 ? (
        <ResultSection
          title="Skills to learn"
          description="Priority, reason, project, practice task and duration."
          icon={Lightbulb}
        >
          <div className="space-y-3">
            {result.skillPlan.map((item, index) => (
              <div key={`${index}-${item.skill}`} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{item.skill}</h4>
                  <Badge variant={item.priority === "high" ? "destructive" : item.priority === "medium" ? "warning" : "secondary"}>
                    {item.priority} priority
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{item.reason}</p>
                <div className="mt-3 grid gap-2 text-sm">
                  <p><span className="font-semibold">Project:</span> {item.project}</p>
                  <p><span className="font-semibold">Practice task:</span> {item.task}</p>
                  <p><span className="font-semibold">Duration:</span> {item.duration}</p>
                </div>
              </div>
            ))}
          </div>
        </ResultSection>
      ) : null}

      <Card className="border-transparent bg-navy-900 text-white">
        <CardContent className="p-5 sm:p-6">
          <p className="text-xs font-semibold tracking-[0.14em] text-blue-300 uppercase">
            Roadmap overview
          </p>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-white/85">
            {result.summary}
          </p>
        </CardContent>
      </Card>

      <ResultSection
        title="Phases"
        description="Work through the phases in order. Each one ends with a milestone."
        icon={Flag}
      >
        <ol className="relative space-y-5 pl-7 before:absolute before:top-2 before:bottom-2 before:left-[11px] before:w-px before:bg-border">
          {result.phases.map((phase, index) => (
            <li key={`${index}-${phase.title}`} className="relative">
              <span className="absolute top-0.5 -left-7 flex size-6 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-xs font-bold text-white shadow-sm">
                {index + 1}
              </span>
              <div className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-semibold">{phase.title}</h4>
                  <Badge variant="default">{phase.duration}</Badge>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {phase.focus}
                </p>

                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Skills
                  </p>
                  <ChipList items={phase.skills} variant="secondary" emptyText="No skills listed." />
                </div>

                <div className="mt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    <ListTodo className="size-3.5" aria-hidden /> Tasks
                  </p>
                  <BulletList items={phase.tasks} tone="blue" emptyText="No tasks listed." />
                </div>

                <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                  <p>
                    <span className="font-semibold">Milestone: </span>
                    {phase.milestone}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </ResultSection>

      <ResultSection
        title="Portfolio projects"
        description="Projects that prove your new skills to employers."
        icon={FolderKanban}
      >
        {result.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects were returned.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {result.projects.map((project, index) => (
              <div
                key={`${index}-${project.title}`}
                className="rounded-xl border border-border bg-muted/30 p-4"
              >
                <h4 className="text-sm font-semibold">{project.title}</h4>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {project.description}
                </p>
                <div className="mt-3">
                  <ChipList items={project.skills} variant="outline" emptyText="No skills listed." />
                </div>
              </div>
            ))}
          </div>
        )}
      </ResultSection>

      <ResultSection title="Job-search tips" icon={Lightbulb}>
        <BulletList items={result.tips} tone="purple" emptyText="No tips were returned." />
      </ResultSection>
    </div>
  );
}
