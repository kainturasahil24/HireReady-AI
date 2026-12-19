"use client";

import * as React from "react";
import { Route, Sparkles, Trash2 } from "lucide-react";
import { RoadmapView } from "@/components/results/roadmap-view";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FormField } from "@/components/shared/form-field";
import { GeneratingState } from "@/components/shared/loading-state";
import { SaveNotice } from "@/components/shared/save-notice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { useAnalysisTask } from "@/hooks/use-analysis-task";
import { apiFetch } from "@/lib/api-client";
import type { RoadmapResult } from "@/lib/ai/schemas";
import type { ResumeListItem } from "@/lib/api-types";
import {
  fieldErrorsFrom,
  roadmapSchema,
  type ExperienceLevel,
} from "@/lib/validations/schemas";

const LEVELS: { value: ExperienceLevel; label: string }[] = [
  { value: "entry", label: "Entry level" },
  { value: "mid", label: "Mid level" },
  { value: "senior", label: "Senior level" },
];

const TIMELINES = ["8", "12", "16", "24"];

export function CareerRoadmap() {
  const task = useAnalysisTask<RoadmapResult>();
  const [targetRole, setTargetRole] = React.useState("");
  const [currentLevel, setCurrentLevel] = React.useState<ExperienceLevel>("entry");
  const [currentSkills, setCurrentSkills] = React.useState("");
  const [timelineWeeks, setTimelineWeeks] = React.useState("12");
  const [weeklyHours, setWeeklyHours] = React.useState("6");
  const [resumeId, setResumeId] = React.useState("");
  const [resumes, setResumes] = React.useState<ResumeListItem[]>([]);
  const [usePaste, setUsePaste] = React.useState(false);
  const [resumeText, setResumeText] = React.useState("");
  const [jobDescription, setJobDescription] = React.useState("");
  const [missingSkills, setMissingSkills] = React.useState("");
  const [weakTopics, setWeakTopics] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [completed, setCompleted] = React.useState<Set<string>>(new Set());
  const resultRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<ResumeListItem[]>("/api/resumes");
        if (!cancelled) {
          setResumes(data);
          if (data.length > 0) setResumeId(data[0].id);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const parsed = roadmapSchema.safeParse({
      targetRole,
      currentLevel,
      currentSkills,
      timelineWeeks,
      weeklyHours,
      resumeId: usePaste ? undefined : resumeId || undefined,
      resumeText: usePaste ? resumeText : undefined,
      jobDescription: jobDescription || undefined,
      missingSkills: missingSkills || undefined,
      weakTopics: weakTopics || undefined,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    setCompleted(new Set());
    const ok = await task.run("/api/roadmap/generate", parsed.data);
    if (ok) {
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  };

  const clearAll = () => {
    setTargetRole("");
    setCurrentLevel("entry");
    setCurrentSkills("");
    setTimelineWeeks("12");
    setWeeklyHours("6");
    setResumeText("");
    setJobDescription("");
    setMissingSkills("");
    setWeakTopics("");
    setFieldErrors({});
    setCompleted(new Set());
    task.reset();
  };

  const toggleTask = async (key: string) => {
    const roadmapId = task.data?.id;
    const next = new Set(completed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setCompleted(next);
    if (roadmapId) {
      try {
        await apiFetch("/api/roadmap/progress", {
          method: "POST",
          body: { roadmapId, completedTasks: Array.from(next) },
        });
      } catch {
        // ignore
      }
    }
  };

  const errors = { ...task.error?.fieldErrors, ...fieldErrors };
  const data = task.data;
  const result = data?.result;

  // Build task keys for phases.
  const phaseTaskKeys: string[][] = result
    ? result.phases.map((phase, pi) =>
        phase.tasks.map((_, ti) => `phase-${pi}-task-${ti}`),
      )
    : [];

  const totalTasks = phaseTaskKeys.flat().length + (result?.skillPlan?.length ?? 0);
  const completedCount = completed.size;
  const progressPct = totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;

  // Recommended next steps: first 3 incomplete tasks.
  const nextSteps: string[] = [];
  if (result) {
    result.phases.forEach((phase, pi) => {
      phase.tasks.forEach((t, ti) => {
        const key = `phase-${pi}-task-${ti}`;
        if (!completed.has(key) && nextSteps.length < 3) nextSteps.push(t);
      });
    });
    (result.skillPlan ?? []).forEach((sp, i) => {
      const key = `skill-${i}`;
      if (!completed.has(key) && nextSteps.length < 3) nextSteps.push(sp.task);
    });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:items-start">
      <Card className="xl:sticky xl:top-24">
        <form onSubmit={submit} noValidate>
          <CardHeader>
            <CardTitle>Build your roadmap</CardTitle>
            <CardDescription>
              Tell us your target role and time. Add resume and job details to personalize.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <FormField id="roadmap-role" label="Target role" error={errors.targetRole}>
              <Input
                id="roadmap-role"
                value={targetRole}
                onChange={(event) => setTargetRole(event.target.value)}
                placeholder="Full Stack Developer"
                maxLength={100}
                aria-invalid={Boolean(errors.targetRole)}
              />
            </FormField>

            <div className="space-y-1.5">
              <Label>Resume</Label>
              <div className="flex gap-2">
                <Button type="button" variant={usePaste ? "outline" : "secondary"} size="sm" onClick={() => setUsePaste(false)}>
                  Uploaded resume
                </Button>
                <Button type="button" variant={usePaste ? "secondary" : "outline"} size="sm" onClick={() => setUsePaste(true)}>
                  Paste text
                </Button>
              </div>
            </div>

            {usePaste ? (
              <FormField id="resume-text" label="Resume text" error={errors.resumeText}>
                <Textarea id="resume-text" value={resumeText} onChange={(e) => setResumeText(e.target.value)} placeholder="Paste resume text…" className="min-h-28" />
              </FormField>
            ) : (
              <FormField id="resume-select" label="Uploaded resume" error={errors.resumeId}>
                {resumes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No uploaded resumes.</p>
                ) : (
                  <Select value={resumeId} onValueChange={setResumeId}>
                    <SelectTrigger id="resume-select" aria-label="Uploaded resume">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {resumes.map((r) => (
                        <SelectItem key={r.id} value={r.id}>{r.title}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            )}

            <FormField id="job-description" label="Job description (optional)" error={errors.jobDescription}>
              <Textarea id="job-description" value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} placeholder="Paste job description…" className="min-h-28" />
            </FormField>

            <FormField id="missing-skills" label="Missing skills (optional)" error={errors.missingSkills}>
              <Input id="missing-skills" value={missingSkills} onChange={(e) => setMissingSkills(e.target.value)} placeholder="Docker, AWS" />
            </FormField>

            <FormField id="weak-topics" label="Weak topics (optional)" error={errors.weakTopics}>
              <Input id="weak-topics" value={weakTopics} onChange={(e) => setWeakTopics(e.target.value)} placeholder="System design, SQL" />
            </FormField>

            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
              <div className="space-y-1.5">
                <Label htmlFor="roadmap-level">Current level</Label>
                <Select value={currentLevel} onValueChange={(value) => setCurrentLevel(value as ExperienceLevel)}>
                  <SelectTrigger id="roadmap-level" aria-label="Current level">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEVELS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="roadmap-timeline">Timeline</Label>
                <Select value={timelineWeeks} onValueChange={setTimelineWeeks}>
                  <SelectTrigger id="roadmap-timeline" aria-label="Timeline in weeks">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMELINES.map((weeks) => (
                      <SelectItem key={weeks} value={weeks}>
                        {weeks} weeks
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <FormField id="roadmap-hours" label="Study time per week" hint="Hours" error={errors.weeklyHours}>
              <Input
                id="roadmap-hours"
                type="number"
                inputMode="numeric"
                min={1}
                max={40}
                value={weeklyHours}
                onChange={(event) => setWeeklyHours(event.target.value)}
                aria-invalid={Boolean(errors.weeklyHours)}
              />
            </FormField>

            <FormField id="roadmap-skills" label="Current skills" optional hint="Separate with commas" error={errors.currentSkills}>
              <Textarea
                id="roadmap-skills"
                value={currentSkills}
                onChange={(event) => setCurrentSkills(event.target.value)}
                placeholder="HTML, CSS, basic JavaScript, Git"
                className="min-h-20"
                maxLength={2_000}
                aria-invalid={Boolean(errors.currentSkills)}
              />
            </FormField>
          </CardContent>
          <CardFooter>
            <Button type="submit" variant="accent" loading={task.status === "loading"} className="flex-1 sm:flex-none">
              {task.status === "loading" ? "Building roadmap…" : (<><Sparkles aria-hidden /> Generate roadmap</>)}
            </Button>
            <Button type="button" variant="ghost" onClick={clearAll} disabled={task.status === "loading"}>
              <Trash2 aria-hidden /> Clear
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div ref={resultRef} className="min-w-0 scroll-mt-24 space-y-4">
        {task.status === "idle" ? (
          <EmptyState icon={Route} title="Your career plan will appear here" description="Set a target role, timeline and study hours. Add resume and job details to personalize." />
        ) : null}

        {task.status === "loading" ? (
          <GeneratingState title="Building your career roadmap…" description="Planning phases, skills, tasks, projects and milestones." />
        ) : null}

        {task.status === "error" && task.error ? (
          <ErrorState title="Roadmap failed" message={task.error.message} code={task.error.code} onRetry={() => void submit()} />
        ) : null}

        {task.status === "success" && result ? (
          <>
            <SaveNotice saved={data?.saved ?? false} />
            {totalTasks > 0 ? (
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold">Progress</p>
                    <p className="text-sm text-muted-foreground">{completedCount} / {totalTasks}</p>
                  </div>
                  <Progress value={progressPct} className="mt-3" />
                  {nextSteps.length > 0 ? (
                    <div className="mt-4">
                      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recommended next steps</p>
                      <ul className="mt-2 space-y-1.5">
                        {nextSteps.map((s, i) => (
                          <li key={i} className="text-sm">• {s}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}

            <RoadmapView result={result} />

            {result.phases.map((phase, pi) => (
              <Card key={pi}>
                <CardHeader>
                  <CardTitle className="text-base">{phase.title} tasks</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {phase.tasks.map((t, ti) => {
                    const key = `phase-${pi}-task-${ti}`;
                    return (
                      <label key={key} className="flex items-start gap-2 text-sm">
                        <input type="checkbox" checked={completed.has(key)} onChange={() => void toggleTask(key)} className="mt-1" />
                        <span className={completed.has(key) ? "line-through text-muted-foreground" : ""}>{t}</span>
                      </label>
                    );
                  })}
                </CardContent>
              </Card>
            ))}

            {result.skillPlan && result.skillPlan.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Skill plan tasks</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {result.skillPlan.map((sp, i) => {
                    const key = `skill-${i}`;
                    return (
                      <label key={key} className="flex items-start gap-2 text-sm">
                        <input type="checkbox" checked={completed.has(key)} onChange={() => void toggleTask(key)} className="mt-1" />
                        <span className={completed.has(key) ? "line-through text-muted-foreground" : ""}>{sp.task}</span>
                      </label>
                    );
                  })}
                </CardContent>
              </Card>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
