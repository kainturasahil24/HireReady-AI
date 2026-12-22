"use client";

import * as React from "react";
import Link from "next/link";
import { FileUp, RefreshCw, Sparkles, Target, Trash2 } from "lucide-react";
import { JobMatchView } from "@/components/results/job-match-view";
import { ErrorState } from "@/components/shared/error-state";
import { WorkspaceEmpty } from "@/components/shared/workspace-empty";
import { FormField } from "@/components/shared/form-field";
import { GeneratingState } from "@/components/shared/loading-state";
import { SaveNotice } from "@/components/shared/save-notice";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAnalysisTask } from "@/hooks/use-analysis-task";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { JobMatchResult } from "@/lib/ai/schemas";
import type { ResumeListItem } from "@/lib/api-types";
import { resumePageLabel } from "@/lib/resume/upload-ui";
import { fieldErrorsFrom, jobMatchSchema } from "@/lib/validations/schemas";

const MAX_JOB_DESCRIPTION = 15_000;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function JobMatcher() {
  const task = useAnalysisTask<JobMatchResult>();

  const [resumes, setResumes] = React.useState<ResumeListItem[]>([]);
  const [resumesLoading, setResumesLoading] = React.useState(true);
  const [resumesError, setResumesError] = React.useState<string | null>(null);
  const [selectedResumeId, setSelectedResumeId] = React.useState("");

  const [jobDescription, setJobDescription] = React.useState("");
  const [jobTitle, setJobTitle] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const resultRef = React.useRef<HTMLDivElement>(null);

  const busy = task.status === "loading";

  const loadResumes = React.useCallback(async (signal?: AbortSignal) => {
    setResumesLoading(true);
    setResumesError(null);
    try {
      const items = await apiFetch<ResumeListItem[]>("/api/resumes", { signal });
      setResumes(items);
      setSelectedResumeId((current) =>
        current && items.some((item) => item.id === current)
          ? current
          : (items[0]?.id ?? ""),
      );
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setResumesError(errorMessage(caught));
    } finally {
      setResumesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    // Start after the effect body so the loading state is not set synchronously.
    const timer = window.setTimeout(() => {
      void loadResumes(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadResumes]);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const parsed = jobMatchSchema.safeParse({
      resumeId: selectedResumeId,
      jobDescription,
      jobTitle,
      company,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    const ok = await task.run("/api/jobs/match", parsed.data);
    if (ok) {
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  };

  const clearFields = () => {
    if (busy) return;
    setJobDescription("");
    setJobTitle("");
    setCompany("");
    setFieldErrors({});
    task.reset();
  };

  const errors = { ...task.error?.fieldErrors, ...fieldErrors };
  const selectedResume = resumes.find((resume) => resume.id === selectedResumeId) ?? null;
  const canAnalyze = !busy && !resumesLoading && resumes.length > 0 && Boolean(selectedResumeId);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:items-start">
      <Card className="min-w-0 overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)] xl:sticky xl:top-24">
        <form onSubmit={submit} noValidate>
          <CardHeader className="border-b border-border/70 bg-[#fbfcff] pb-5">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary-soft text-primary">
                <Target className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <CardTitle>Match a resume to a job</CardTitle>
                <CardDescription className="mt-1.5">
                  Pick one of your uploaded resumes and paste the job description. You get a
                  match percentage, skill gaps and simple next steps.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {task.error && Object.keys(task.error.fieldErrors ?? {}).length > 0 ? (
              <Alert variant="destructive" title="Check your input">
                Fix the highlighted fields and try again.
              </Alert>
            ) : null}

            <div className="space-y-3 rounded-xl border border-border/80 bg-[#fbfcff] p-4">
            {resumesLoading ? (
              <FormField id="matcher-resume" label="Resume">
                <Select value={undefined} disabled>
                  <SelectTrigger id="matcher-resume">
                    <SelectValue placeholder="Loading your resumes…" />
                  </SelectTrigger>
                </Select>
              </FormField>
            ) : resumesError ? (
              <Alert
                variant="destructive"
                title="Could not load your resumes"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadResumes()}
                  >
                    <RefreshCw aria-hidden />
                    Retry
                  </Button>
                }
              >
                {resumesError}
              </Alert>
            ) : resumes.length === 0 ? (
              <Alert
                variant="info"
                title="No uploaded resumes yet"
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href="/dashboard/resume-analyzer">
                      <FileUp aria-hidden />
                      Upload a resume
                    </Link>
                  </Button>
                }
              >
                Upload a PDF or DOCX resume in the Resume Analyzer first. Then come
                back here to compare it with a job.
              </Alert>
            ) : (
              <FormField
                id="matcher-resume"
                label="Resume"
                hint="From your uploaded resumes"
                error={errors.resumeId}
              >
                <Select
                  value={selectedResumeId || undefined}
                  onValueChange={setSelectedResumeId}
                  disabled={busy}
                >
                  <SelectTrigger id="matcher-resume" aria-invalid={Boolean(errors.resumeId)}>
                    <SelectValue placeholder="Select an uploaded resume" />
                  </SelectTrigger>
                  <SelectContent>
                    {resumes.map((resume) => (
                      <SelectItem key={resume.id} value={resume.id}>
                        {resume.fileName || resume.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}

            {selectedResume ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {formatBytes(selectedResume.fileSize)}
                {resumePageLabel(selectedResume.pageCount) ? (
                  <> · {resumePageLabel(selectedResume.pageCount)}</>
                ) : null}{" "}
                · {selectedResume.extractedChars.toLocaleString()} characters read
              </p>
            ) : null}
            </div>

            <div className="space-y-4 rounded-xl border border-border/80 bg-[#fbfcff] p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="matcher-title"
                label="Job title"
                optional
                error={errors.jobTitle}
              >
                <Input
                  id="matcher-title"
                  value={jobTitle}
                  onChange={(event) => setJobTitle(event.target.value)}
                  placeholder="Frontend Developer"
                  maxLength={120}
                  disabled={busy}
                  aria-invalid={Boolean(errors.jobTitle)}
                />
              </FormField>
              <FormField
                id="matcher-company"
                label="Company"
                optional
                error={errors.company}
              >
                <Input
                  id="matcher-company"
                  value={company}
                  onChange={(event) => setCompany(event.target.value)}
                  placeholder="Acme Inc."
                  maxLength={120}
                  disabled={busy}
                  aria-invalid={Boolean(errors.company)}
                />
              </FormField>
            </div>

            <FormField
              id="matcher-job"
              label="Job description"
              hint={`${jobDescription.trim().length.toLocaleString()} / ${MAX_JOB_DESCRIPTION.toLocaleString()}`}
              error={errors.jobDescription}
            >
              <Textarea
                id="matcher-job"
                value={jobDescription}
                onChange={(event) => setJobDescription(event.target.value)}
                placeholder="Paste the full job description here, including the skills and requirements…"
                className="min-h-56"
                maxLength={MAX_JOB_DESCRIPTION}
                disabled={busy}
                aria-invalid={Boolean(errors.jobDescription)}
              />
            </FormField>
            <p className="text-xs leading-relaxed text-muted-foreground">
              At least 80 characters. More detail gives a better skill check.
            </p>
            </div>
          </CardContent>
          <CardFooter className="border-t border-border/70 bg-muted/25">
            <Button
              type="submit"
              variant="accent"
              loading={busy}
              disabled={!canAnalyze && !busy}
              className="flex-1 sm:flex-none"
            >
              {busy ? (
                "Analyzing match…"
              ) : (
                <>
                  <Sparkles aria-hidden />
                  Analyze Match
                </>
              )}
            </Button>
            <Button type="button" variant="ghost" onClick={clearFields} disabled={busy}>
              <Trash2 aria-hidden />
              Clear
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div ref={resultRef} className="min-w-0 scroll-mt-24 space-y-4">
        {task.status === "idle" ? (
          <WorkspaceEmpty
            icon={Target}
            title="See how well your resume fits a job"
            description="Select an uploaded resume and paste a job description. You get a match percentage, matched and missing skills, relevant experience and easy next steps."
          />
        ) : null}

        {task.status === "loading" ? (
          <GeneratingState
            title="Comparing your resume with the job…"
            description="Reading the job description, checking skills against your resume and finding your most relevant experience."
          />
        ) : null}

        {task.status === "error" && task.error ? (
          <>
            <ErrorState
              title="Match failed"
              message={task.error.message}
              code={task.error.code}
              onRetry={() => void submit()}
            />
            {task.error.code === "AI_NOT_CONFIGURED" ? (
              <Alert variant="info" title="Connect Gemini to run matches">
                Create a key at Google AI Studio, then add{" "}
                <code className="rounded bg-black/5 px-1 font-mono text-xs">GEMINI_API_KEY</code>{" "}
                to <code className="rounded bg-black/5 px-1 font-mono text-xs">.env</code> and
                restart the dev server.
              </Alert>
            ) : null}
            {task.error.code === "AI_RATE_LIMITED" ? (
              <Alert variant="warning" title="Gemini is busy">
                Wait a minute, then press Try again. Your resume choice and job description
                are kept.
              </Alert>
            ) : null}
            {task.error.code === "RESUME_NOT_FOUND" ? (
              <Alert
                variant="warning"
                title="Resume not found"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadResumes()}
                  >
                    <RefreshCw aria-hidden />
                    Refresh list
                  </Button>
                }
              >
                This resume is no longer available. Refresh your resume list and select it
                again.
              </Alert>
            ) : null}
          </>
        ) : null}

        {task.status === "success" && task.data ? (
          <>
            <SaveNotice saved={task.data.saved} />
            {task.data.saved ? (
              <Alert variant="success" title="Match saved">
                You can find it again on the Results page.
              </Alert>
            ) : null}
            <JobMatchView result={task.data.result} />
          </>
        ) : null}
      </div>
    </div>
  );
}
