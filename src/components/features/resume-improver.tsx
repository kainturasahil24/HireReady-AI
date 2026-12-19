"use client";

import * as React from "react";
import {
  Check,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FormField } from "@/components/shared/form-field";
import { GeneratingState } from "@/components/shared/loading-state";
import { SaveNotice } from "@/components/shared/save-notice";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { ResumeImprovementResult, ResumeImprovementSuggestion } from "@/lib/ai/schemas";
import type { ResumeListItem, SavedAnalysis } from "@/lib/api-types";
import type { AcceptImprovementResponse } from "@/lib/api-types";
import { resumePageLabel } from "@/lib/resume/upload-ui";
import {
  fieldErrorsFrom,
  resumeImproveSchema,
  type ImproveTone,
} from "@/lib/validations/schemas";
import { CopyButton } from "@/components/shared/copy-button";

const TONES: { value: ImproveTone; label: string; description: string }[] = [
  { value: "impactful", label: "Impactful", description: "Strong verbs and measurable results" },
  { value: "concise", label: "Concise", description: "Shorter, tighter bullets" },
  { value: "ats_friendly", label: "ATS friendly", description: "Plain language and standard keywords" },
];

const TAG_LABELS: Record<string, string> = {
  grammar: "Grammar",
  action_verbs: "Action verbs",
  clarity: "Clarity",
  professional_tone: "Professional tone",
  job_customization: "Job fit",
};

type SuggestionStatus = "pending" | "accepted" | "rejected";

export function ResumeImprover() {
  const [resumes, setResumes] = React.useState<ResumeListItem[]>([]);
  const [resumesLoading, setResumesLoading] = React.useState(true);
  const [resumesError, setResumesError] = React.useState<string | null>(null);
  const [selectedResumeId, setSelectedResumeId] = React.useState("");

  const [targetRole, setTargetRole] = React.useState("");
  const [jobDescription, setJobDescription] = React.useState("");
  const [tone, setTone] = React.useState<ImproveTone>("impactful");

  const [phase, setPhase] = React.useState<"idle" | "loading" | "success" | "error">("idle");
  const [analysis, setAnalysis] = React.useState<SavedAnalysis<ResumeImprovementResult> | null>(null);
  const [error, setError] = React.useState<{ message: string; code?: string; fieldErrors?: Record<string, string[]> } | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});

  const [statuses, setStatuses] = React.useState<Record<number, SuggestionStatus>>({});
  const [edited, setEdited] = React.useState<Record<number, string>>({});
  const [saving, setSaving] = React.useState<Record<number, boolean>>({});
  const [acceptError, setAcceptError] = React.useState<Record<number, string>>({});
  const [regenBusy, setRegenBusy] = React.useState<Record<number, boolean>>({});
  const [regenError, setRegenError] = React.useState<Record<number, string>>({});

  const [copiedAll, setCopiedAll] = React.useState(false);
  const resultRef = React.useRef<HTMLDivElement>(null);
  const requestIdRef = React.useRef(0);

  const busy = phase === "loading";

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
    const timer = window.setTimeout(() => {
      void loadResumes(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadResumes]);

  const run = async (data: {
    resumeId: string;
    targetRole: string;
    jobDescription: string;
    tone: ImproveTone;
  }) => {
    const requestId = ++requestIdRef.current;
    setPhase("loading");
    setError(null);
    setFieldErrors({});
    try {
      const saved = await apiFetch<SavedAnalysis<ResumeImprovementResult>>(
        "/api/resume/improve",
        {
          method: "POST",
          body: {
            resumeId: data.resumeId,
            targetRole: data.targetRole || undefined,
            jobDescription: data.jobDescription || undefined,
            tone: data.tone,
          },
        },
      );
      if (requestId !== requestIdRef.current) return;
      setAnalysis(saved);
      setStatuses({});
      setEdited({});
      setAcceptError({});
      setRegenError({});
      setPhase("success");
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (caught) {
      if (requestId !== requestIdRef.current) return;
      if (caught && typeof caught === "object" && "fieldErrors" in caught) {
        const fe = (caught as { fieldErrors?: Record<string, string[]> }).fieldErrors;
        if (fe) setFieldErrors(fe);
      }
      setError({
        message: errorMessage(caught),
        code: caught && typeof caught === "object" && "code" in caught ? String((caught as { code?: string }).code) : undefined,
        fieldErrors: caught && typeof caught === "object" && "fieldErrors" in caught
          ? ((caught as { fieldErrors?: Record<string, string[]> }).fieldErrors)
          : undefined,
      });
      setPhase("error");
    } finally {
      if (requestId === requestIdRef.current) setPhase((p) => (p === "loading" ? p : p));
    }
  };

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const parsed = resumeImproveSchema.safeParse({
      resumeId: selectedResumeId,
      targetRole,
      jobDescription,
      tone,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    await run({
      resumeId: selectedResumeId,
      targetRole,
      jobDescription,
      tone,
    });
  };

  const clearAll = () => {
    if (busy) return;
    setTargetRole("");
    setJobDescription("");
    setTone("impactful");
    setFieldErrors({});
    setPhase("idle");
    setAnalysis(null);
    setError(null);
    setStatuses({});
    setEdited({});
    setAcceptError({});
    setRegenError({});
  };

  const accept = async (index: number) => {
    if (!analysis?.id) return;
    const suggestion = analysis.result.suggestions[index];
    if (!suggestion) return;
    const improved = edited[index] ?? suggestion.improved;
    setSaving((prev) => ({ ...prev, [index]: true }));
    setAcceptError((prev) => ({ ...prev, [index]: "" }));
    try {
      await apiFetch<AcceptImprovementResponse>("/api/resume/improve/accept", {
        method: "POST",
        body: {
          analysisId: analysis.id,
          section: suggestion.section,
          originalText: suggestion.original,
          improvedText: improved,
        },
      });
      setStatuses((prev) => ({ ...prev, [index]: "accepted" }));
    } catch (caught) {
      setAcceptError((prev) => ({ ...prev, [index]: errorMessage(caught) }));
    } finally {
      setSaving((prev) => ({ ...prev, [index]: false }));
    }
  };

  const reject = (index: number) => {
    setStatuses((prev) => ({ ...prev, [index]: "rejected" }));
  };

  const undo = (index: number) => {
    setStatuses((prev) => ({ ...prev, [index]: "pending" }));
  };

  const regenerate = async (index: number) => {
    if (!analysis) return;
    const suggestion = analysis.result.suggestions[index];
    if (!suggestion) return;
    if (!selectedResumeId) {
      setRegenError((prev) => ({ ...prev, [index]: "Select an uploaded resume to regenerate." }));
      return;
    }
    const previous = edited[index] ?? suggestion.improved;
    setRegenBusy((prev) => ({ ...prev, [index]: true }));
    setRegenError((prev) => ({ ...prev, [index]: "" }));
    try {
      const response = await apiFetch<{ suggestion: ResumeImprovementSuggestion }>(
        "/api/resume/improve",
        {
          method: "POST",
          body: {
            resumeId: selectedResumeId,
            targetRole: targetRole || undefined,
            jobDescription: jobDescription || undefined,
            tone,
            regenerate: {
              section: suggestion.section,
              original: suggestion.original,
              previous,
            },
          },
        },
      );
      setAnalysis((prev) =>
        prev
          ? {
              ...prev,
              result: {
                ...prev.result,
                suggestions: prev.result.suggestions.map((item, i) =>
                  i === index ? response.suggestion : item,
                ),
              },
            }
          : prev,
      );
      setEdited((prev) => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
      setStatuses((prev) => ({ ...prev, [index]: "pending" }));
    } catch (caught) {
      setRegenError((prev) => ({ ...prev, [index]: errorMessage(caught) }));
    } finally {
      setRegenBusy((prev) => ({ ...prev, [index]: false }));
    }
  };

  const copyAccepted = async () => {
    if (!analysis) return;
    const texts = analysis.result.suggestions
      .map((s, i) => (statuses[i] === "accepted" ? (edited[i] ?? s.improved) : null))
      .filter((v): v is string => Boolean(v));
    try {
      await navigator.clipboard.writeText(texts.join("\n\n"));
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1500);
    } catch {
      setCopiedAll(false);
    }
  };

  const errors = { ...error?.fieldErrors, ...fieldErrors };
  const selectedResume = resumes.find((resume) => resume.id === selectedResumeId) ?? null;
  const canImprove = !busy && !resumesLoading && resumes.length > 0 && Boolean(selectedResumeId);

  const acceptedCount = analysis
    ? analysis.result.suggestions.filter((_, i) => statuses[i] === "accepted").length
    : 0;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:items-start">
      <Card className="min-w-0 xl:sticky xl:top-24">
        <form onSubmit={submit} noValidate>
          <CardHeader>
            <CardTitle>Rewrite your resume content</CardTitle>
            <CardDescription>
              Get a stronger summary, rewritten bullets and a list of keywords to
              add. Content is rewritten from your own resume, not invented.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {error ? (
              <Alert variant="destructive" title="Rewrite failed">
                {error.message}
                {error.code ? ` (${error.code})` : ""}
              </Alert>
            ) : null}

            {resumesLoading ? (
              <FormField id="improver-resume" label="Resume">
                <Select value={undefined} disabled>
                  <SelectTrigger id="improver-resume">
                    <SelectValue placeholder="Loading your resumes…" />
                  </SelectTrigger>
                </Select>
              </FormField>
            ) : resumesError ? (
              <Alert
                variant="destructive"
                title="Could not load your resumes"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={() => void loadResumes()}>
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
                      <Wand2 aria-hidden />
                      Upload a resume
                    </Link>
                  </Button>
                }
              >
                Upload a PDF or DOCX resume in the Resume Analyzer first. Then come
                back here to improve it.
              </Alert>
            ) : (
              <FormField id="improver-resume" label="Resume" error={errors.resumeId}>
                <Select value={selectedResumeId} onValueChange={setSelectedResumeId}>
                  <SelectTrigger id="improver-resume" aria-invalid={Boolean(errors.resumeId)}>
                    <SelectValue placeholder="Choose a resume" />
                  </SelectTrigger>
                  <SelectContent>
                    {resumes.map((resume) => (
                      <SelectItem key={resume.id} value={resume.id}>
                        {resume.title}
                        {resumePageLabel(resume.pageCount)
                          ? ` · ${resumePageLabel(resume.pageCount)}`
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}

            {selectedResume ? (
              <p className="text-xs text-muted-foreground">
                {selectedResume.fileName} · {selectedResume.fileSize.toLocaleString()} bytes
              </p>
            ) : null}

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-1">
              <FormField
                id="improver-role"
                label="Target role"
                optional
                error={errors.targetRole}
                className="min-w-0"
              >
                <Input
                  id="improver-role"
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.target.value)}
                  placeholder="Data Analyst"
                  maxLength={120}
                  aria-invalid={Boolean(errors.targetRole)}
                />
              </FormField>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="improver-tone">Writing style</Label>
                <Select value={tone} onValueChange={(value) => setTone(value as ImproveTone)}>
                  <SelectTrigger id="improver-tone" aria-label="Writing style">
                    <SelectValue placeholder="Choose a style" />
                  </SelectTrigger>
                  <SelectContent>
                    {TONES.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label} — {item.description}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <FormField
              id="improver-job"
              label="Job description"
              optional
              hint="Tailors the rewrite to a job"
              error={errors.jobDescription}
            >
              <Textarea
                id="improver-job"
                value={jobDescription}
                onChange={(event) => setJobDescription(event.target.value)}
                placeholder="Paste a job description here…"
                className="min-h-32"
                maxLength={15_000}
                aria-invalid={Boolean(errors.jobDescription)}
              />
            </FormField>
          </CardContent>
          <CardFooter>
            <Button type="submit" variant="accent" loading={busy} disabled={!canImprove} className="flex-1 sm:flex-none">
              {busy ? (
                "Improving…"
              ) : (
                <>
                  <Sparkles aria-hidden />
                  Improve resume
                </>
              )}
            </Button>
            <Button type="button" variant="ghost" onClick={clearAll} disabled={busy}>
              <Trash2 aria-hidden />
              Clear
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div ref={resultRef} className="min-w-0 scroll-mt-24 space-y-4">
        {phase === "idle" ? (
          <EmptyState
            icon={Wand2}
            title="Stronger bullets, written from your own content"
            description="Pick an uploaded resume to get a rewritten summary, stronger bullet points with before/after views, and keywords to add."
          />
        ) : null}

        {phase === "loading" ? (
          <GeneratingState
            title="Rewriting your resume content…"
            description="Improving your summary and bullets without inventing experience."
          />
        ) : null}

        {phase === "error" && error ? (
          <ErrorState
            title="Rewrite failed"
            message={error.message}
            code={error.code}
            onRetry={() => void submit()}
          />
        ) : null}

        {phase === "success" && analysis ? (
          <>
            <SaveNotice saved={analysis.saved} />
            {!analysis.id ? (
              <Alert variant="warning" title="Accepted changes cannot be saved">
                The database is not configured, so Accept will stay disabled.
                You can still copy the improved text.
              </Alert>
            ) : null}

            <Alert variant="info" title="What changed">
              {analysis.result.summary}
            </Alert>

            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                  <span>Before and after suggestions</span>
                  {acceptedCount > 0 ? (
                    <Badge variant="success">{acceptedCount} accepted</Badge>
                  ) : null}
                </CardTitle>
                <CardDescription>
                  Each item was checked so it does not add new facts, numbers,
                  skills or degrees. AI-generated content is marked clearly.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {analysis.result.suggestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No safe suggestions could be generated. Try a longer resume.
                  </p>
                ) : (
                  <ul className="space-y-4">
                    {analysis.result.suggestions.map((suggestion, index) => {
                      const status = statuses[index] ?? "pending";
                      const improved = edited[index] ?? suggestion.improved;
                      const isAccepted = status === "accepted";
                      const isRejected = status === "rejected";
                      const canEdit = !isAccepted && !isRejected;
                      return (
                        <li
                          key={`${index}-${suggestion.original.slice(0, 24)}`}
                          className={`rounded-xl border border-border p-4 ${isRejected ? "opacity-60" : ""}`}
                        >
                          <div className="mb-3 flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{suggestion.section}</Badge>
                            {suggestion.tags.map((tag) => (
                              <Badge key={tag} variant="secondary">
                                {TAG_LABELS[tag] ?? tag}
                              </Badge>
                            ))}
                            {isAccepted ? (
                              <Badge variant="success">Accepted · saved</Badge>
                            ) : null}
                            {isRejected ? (
                              <Badge variant="outline">Rejected</Badge>
                            ) : null}
                            {!isAccepted && !isRejected ? (
                              <Badge variant="warning">AI-generated</Badge>
                            ) : null}
                          </div>

                          <div className="grid gap-3 lg:grid-cols-[1fr_auto_1fr] lg:items-start">
                            <div className="rounded-lg bg-red-50/70 p-3">
                              <p className="text-[11px] font-semibold tracking-wide text-red-700 uppercase">
                                Before (your resume)
                              </p>
                              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground line-through decoration-red-300">
                                {suggestion.original}
                              </p>
                            </div>
                            <span className="mx-auto hidden text-muted-foreground lg:mt-10 lg:block" aria-hidden>
                              →
                            </span>
                            <div className="rounded-lg bg-emerald-50/70 p-3">
                              <p className="text-[11px] font-semibold tracking-wide text-emerald-700 uppercase">
                                After (AI suggestion)
                              </p>
                              <Textarea
                                value={improved}
                                onChange={(event) =>
                                  setEdited((prev) => ({
                                    ...prev,
                                    [index]: event.target.value,
                                  }))
                                }
                                disabled={!canEdit || regenBusy[index]}
                                className="mt-1.5 min-h-24 text-sm"
                                aria-label={`Improved text for suggestion ${index + 1}`}
                              />
                            </div>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                            <span className="font-semibold text-foreground">Why: </span>
                            {suggestion.reason}
                          </p>

                          {acceptError[index] ? (
                            <p className="mt-2 text-xs text-destructive">{acceptError[index]}</p>
                          ) : null}
                          {regenError[index] ? (
                            <p className="mt-2 text-xs text-destructive">{regenError[index]}</p>
                          ) : null}

                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            {isAccepted ? (
                              <CopyButton text={improved} size="sm" />
                            ) : isRejected ? (
                              <Button type="button" size="sm" variant="outline" onClick={() => undo(index)}>
                                Undo reject
                              </Button>
                            ) : (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="accent"
                                  loading={saving[index]}
                                  disabled={
                                    saving[index] ||
                                    regenBusy[index] ||
                                    !analysis.id
                                  }
                                  onClick={() => void accept(index)}
                                  title={
                                    !analysis.id
                                      ? "Accepted changes need a saved result"
                                      : undefined
                                  }
                                >
                                  {saving[index] ? "Saving…" : "Accept"}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={saving[index] || regenBusy[index]}
                                  onClick={() => reject(index)}
                                >
                                  <X aria-hidden />
                                  Reject
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  loading={regenBusy[index]}
                                  disabled={saving[index] || regenBusy[index]}
                                  onClick={() => void regenerate(index)}
                                >
                                  <RefreshCw aria-hidden />
                                  Regenerate
                                </Button>
                                <CopyButton text={improved} size="sm" />
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {acceptedCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <Button type="button" variant="outline" size="sm" onClick={() => void copyAccepted()}>
                      {copiedAll ? <Check aria-hidden /> : null}
                      {copiedAll ? "Copied" : "Copy accepted changes"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      {acceptedCount} accepted change{acceptedCount === 1 ? "" : "s"} saved. Your
                      original resume is unchanged.
                    </p>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Stronger action verbs</CardTitle>
                <CardDescription>
                  Try one of these verbs in place of a weak phrase.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {analysis.result.actionVerbSuggestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No action-verb suggestions were returned.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {analysis.result.actionVerbSuggestions.map((item, index) => (
                      <li key={`${index}-${item.phrase}`} className="rounded-xl border border-border p-3">
                        <p className="text-sm text-muted-foreground">
                          <span className="font-medium text-foreground">{item.phrase}</span>
                          {" → "}
                          {item.strongerOptions.map((verb) => (
                            <span
                              key={verb}
                              className="mr-1 inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800"
                            >
                              {verb}
                            </span>
                          ))}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Extra tips</CardTitle>
              </CardHeader>
              <CardContent>
                {analysis.result.tips.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No extra tips were returned.</p>
                ) : (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {analysis.result.tips.map((tip, index) => (
                      <li key={`${index}-${tip.slice(0, 24)}`}>{tip}</li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  );
}