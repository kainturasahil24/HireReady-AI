"use client";

import * as React from "react";
import { CloudUpload, FileSearch, FileText, Sparkles, Trash2, X } from "lucide-react";
import { AnalysisNotice, ResumeAnalysisView } from "@/components/results/resume-analysis-view";
import { ErrorState } from "@/components/shared/error-state";
import { WorkspaceEmpty } from "@/components/shared/workspace-empty";
import { FormField } from "@/components/shared/form-field";
import { GeneratingState } from "@/components/shared/loading-state";
import { SaveNotice } from "@/components/shared/save-notice";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  ApiRequestError,
  apiFetch,
  errorMessage,
  uploadFileWithProgress,
} from "@/lib/api-client";
import type { SavedAnalysis, UploadedResume } from "@/lib/api-types";
import type { ResumeAnalysisResult } from "@/lib/ai/schemas";
import {
  MAX_UPLOAD_LABEL,
  MAX_UPLOAD_PAGES,
} from "@/lib/resume/constants";
import {
  docxErrorHint,
  resumePageLabel,
  validateSelectedFile,
} from "@/lib/resume/upload-ui";
import { cn } from "@/lib/utils";

type Phase = "idle" | "uploading" | "analyzing" | "success" | "error";

type AnalyzerError = {
  message: string;
  code?: string;
  fieldErrors?: Record<string, string[]>;
  stage: "upload" | "analysis";
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


export function ResumeAnalyzer() {
  const [file, setFile] = React.useState<File | null>(null);
  const [targetRole, setTargetRole] = React.useState("");
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [progress, setProgress] = React.useState(0);
  const [error, setError] = React.useState<AnalyzerError | null>(null);
  const [result, setResult] = React.useState<SavedAnalysis<ResumeAnalysisResult> | null>(null);
  const [uploaded, setUploaded] = React.useState<UploadedResume | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const resultRef = React.useRef<HTMLDivElement>(null);
  const busyRef = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const requestIdRef = React.useRef(0);

  const busy = phase === "uploading" || phase === "analyzing";

  const selectFile = (candidate: File) => {
    if (busy) return;
    const problem = validateSelectedFile(candidate);
    setUploaded(null);
    if (problem) {
      setFile(null);
      setFileError(problem);
      return;
    }
    setFileError(null);
    setFile(candidate);
    setError(null);
    setResult(null);
    setProgress(0);
    setPhase("idle");
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const files = event.dataTransfer.files;
    if (!files || files.length === 0) {
      setFileError("Drop a PDF or DOCX file here.");
      return;
    }
    if (files.length > 1) {
      setFileError("Upload one PDF or DOCX file at a time.");
      return;
    }
    selectFile(files[0]);
  };

  /** Send the uploaded resume id to the analyzer and show the result. */
  const analyzeUploadedResume = async (
    requestId: number,
    resumeId: string,
    role: string,
    signal: AbortSignal,
  ): Promise<void> => {
    setPhase("analyzing");
    setError(null);
    try {
      const data = await apiFetch<SavedAnalysis<ResumeAnalysisResult>>(
        "/api/resume/analyze",
        {
          method: "POST",
          body: { resumeId, targetRole: role.trim() || undefined },
          signal,
        },
      );
      if (requestId !== requestIdRef.current) return;
      setResult(data);
      setPhase("success");
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (caught) {
      if (requestId !== requestIdRef.current) return;
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (caught instanceof ApiRequestError) {
        setError({
          message: caught.message,
          code: caught.code,
          fieldErrors: caught.fieldErrors,
          stage: "analysis",
        });
      } else {
        setError({ message: errorMessage(caught), code: "UNKNOWN_ERROR", stage: "analysis" });
      }
      setPhase("error");
    }
  };

  /** Upload the PDF or DOCX with progress, then run the analysis. */
  const startAnalysis = async (): Promise<void> => {
    if (busyRef.current) return;
    if (!file) {
      setFileError("Choose a PDF or DOCX resume first.");
      return;
    }
    const problem = validateSelectedFile(file);
    if (problem) {
      setFileError(problem);
      return;
    }

    busyRef.current = true;
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setFileError(null);
    setError(null);
    setResult(null);
    setUploaded(null);
    setProgress(0);
    setPhase("uploading");

    try {
      const form = new FormData();
      form.append("file", file);
      const upload = await uploadFileWithProgress<UploadedResume>(
        "/api/resume/upload",
        form,
        {
          signal: controller.signal,
          onProgress: (percent) => {
            if (requestId === requestIdRef.current) setProgress(percent);
          },
        },
      );
      if (requestId !== requestIdRef.current) return;

      setUploaded(upload);
      setProgress(100);
      await analyzeUploadedResume(
        requestId,
        upload.resumeId,
        targetRole,
        controller.signal,
      );
    } catch (caught) {
      if (requestId !== requestIdRef.current) return;
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (caught instanceof ApiRequestError) {
        setError({
          message: caught.message,
          code: caught.code,
          fieldErrors: caught.fieldErrors,
          stage: "upload",
        });
      } else {
        setError({ message: errorMessage(caught), code: "UNKNOWN_ERROR", stage: "upload" });
      }
      setPhase("error");
    } finally {
      if (requestId === requestIdRef.current) {
        busyRef.current = false;
        abortRef.current = null;
      }
    }
  };

  /** Retry only the failed step. A completed upload is not sent again. */
  const retry = () => {
    if (busyRef.current) return;
    if (!uploaded) {
      void startAnalysis();
      return;
    }
    busyRef.current = true;
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    void analyzeUploadedResume(
      requestId,
      uploaded.resumeId,
      targetRole,
      controller.signal,
    ).finally(() => {
      if (requestId === requestIdRef.current) {
        busyRef.current = false;
        abortRef.current = null;
      }
    });
  };

  /** Clear everything. While busy this cancels the running request. */
  const clearAll = () => {
    requestIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    setFile(null);
    setTargetRole("");
    setFileError(null);
    setError(null);
    setResult(null);
    setUploaded(null);
    setProgress(0);
    setPhase("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeFile = () => {
    if (busy) return;
    setFile(null);
    setFileError(null);
    setError(null);
    setResult(null);
    setUploaded(null);
    setProgress(0);
    setPhase("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const fieldErrors = error?.fieldErrors ?? {};
  const uploadedPages = uploaded ? resumePageLabel(uploaded.pageCount) : null;
  const docxHint = error ? docxErrorHint(error.code) : null;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:items-start">
      <Card className="min-w-0 overflow-hidden rounded-2xl border-border/80 shadow-[var(--shadow-md)] xl:sticky xl:top-24">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            retry();
          }}
          noValidate
        >
          <CardHeader className="border-b border-border/70 bg-[#fbfcff] pb-5">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary-soft text-primary">
                <CloudUpload className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <CardTitle>Upload your resume</CardTitle>
                <CardDescription className="mt-1.5">
                  Add your PDF or DOCX resume. HireReady AI reads the text, then
                  returns an ATS estimate, section details and specific edits.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {error && Object.keys(fieldErrors).length > 0 ? (
              <Alert variant="destructive" title="Check your input">
                Fix the highlighted fields and try again.
              </Alert>
            ) : null}

            <div className="space-y-2">
              <label
                htmlFor="resume-file"
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!busy) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center outline-none transition-colors focus-within:ring-2 focus-within:ring-ring",
                  dragging
                    ? "border-primary bg-primary-soft"
                    : "border-border-strong bg-[#fbfcff] hover:border-primary/50 hover:bg-primary-soft/40",
                  busy && "cursor-not-allowed opacity-60",
                  fileError && "border-destructive/50",
                )}
              >
                <span className="flex size-11 items-center justify-center rounded-xl border border-primary/10 bg-card text-primary shadow-[var(--shadow-sm)]">
                  <CloudUpload className="size-5" aria-hidden />
                </span>
                <span className="text-sm font-semibold text-navy-900">
                  {dragging
                    ? "Drop your PDF or DOCX here"
                    : "Drag and drop your PDF or DOCX here"}
                </span>
                <span className="text-xs text-muted-foreground">or click to browse</span>
                <span className="mt-1 rounded-md border border-border/70 bg-card px-2.5 py-1 text-xs text-muted-foreground">
                  PDF or DOCX · up to {MAX_UPLOAD_LABEL} · PDF up to{" "}
                  {MAX_UPLOAD_PAGES} pages
                </span>
                <input
                  ref={fileInputRef}
                  id="resume-file"
                  type="file"
                  accept=".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  disabled={busy}
                  aria-describedby={fileError ? "resume-file-error" : undefined}
                  onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    if (chosen) selectFile(chosen);
                    event.target.value = "";
                  }}
                />
              </label>
              {fileError ? (
                <p id="resume-file-error" role="alert" className="text-xs font-medium text-destructive">
                  {fileError}
                </p>
              ) : null}
            </div>

            {file ? (
              <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-[#fbfcff] p-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary-soft">
                  <FileText className="size-4 text-primary" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-navy-900">{file.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                </div>
                {!busy ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    aria-label="Remove selected file"
                    onClick={removeFile}
                  >
                    <X aria-hidden />
                  </Button>
                ) : null}
              </div>
            ) : null}

            {phase === "uploading" ? (
              <div className="space-y-2 rounded-xl border border-border/80 bg-[#fbfcff] p-3" role="status" aria-live="polite">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-navy-900">Uploading and reading your resume…</span>
                  <span className="font-medium text-muted-foreground tabular-nums">{progress}%</span>
                </div>
                <Progress value={progress} />
              </div>
            ) : null}

            {uploaded ? (
              <p className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                Read {uploaded.extractedChars.toLocaleString()} characters from{" "}
                {uploadedPages ? <>{uploadedPages} of </> : null}
                <span className="font-medium text-foreground">{uploaded.fileName}</span>.
              </p>
            ) : null}

            <FormField
              id="analyzer-target-role"
              label="Target role"
              optional
              hint="e.g. Frontend Developer"
              error={fieldErrors.targetRole}
            >
              <Input
                id="analyzer-target-role"
                value={targetRole}
                onChange={(event) => setTargetRole(event.target.value)}
                placeholder="Frontend Developer"
                maxLength={120}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.targetRole)}
              />
            </FormField>
            <p className="-mt-2 text-xs leading-relaxed text-muted-foreground">
              A target role helps the keyword check. It is optional.
            </p>
          </CardContent>
          <CardFooter className="border-t border-border/70 bg-muted/25">
            <Button
              type="submit"
              variant="accent"
              loading={busy}
              disabled={!file && !busy}
              className="flex-1 sm:flex-none"
            >
              {phase === "uploading" ? (
                "Uploading…"
              ) : phase === "analyzing" ? (
                "Analyzing…"
              ) : (
                <>
                  <Sparkles aria-hidden />
                  Upload &amp; analyze
                </>
              )}
            </Button>
            <Button type="button" variant="ghost" onClick={clearAll}>
              {busy ? (
                <>
                  <X aria-hidden />
                  Cancel
                </>
              ) : (
                <>
                  <Trash2 aria-hidden />
                  Clear
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div ref={resultRef} className="min-w-0 scroll-mt-24 space-y-4">
        {phase === "idle" && !result ? (
          <WorkspaceEmpty
            icon={FileSearch}
            title="Your analysis will appear here"
            description="Upload a PDF or DOCX resume on the left. HireReady AI extracts the text, then returns a real analysis with an ATS estimate."
          />
        ) : null}

        {phase === "uploading" ? (
          <GeneratingState
            title="Reading your resume…"
            description="Checking the file and extracting the text. This takes a few seconds."
          />
        ) : null}

        {phase === "analyzing" ? (
          <GeneratingState
            title="Analyzing your resume…"
            description="Gemini is reading the extracted text. The HireReady ATS checklist runs on the result."
          />
        ) : null}

        {phase === "error" && error ? (
          <>
            <ErrorState
              title={error.stage === "upload" ? "Upload failed" : "Analysis failed"}
              message={error.message}
              code={error.code}
              onRetry={retry}
            />
            {error.code === "AI_NOT_CONFIGURED" ? (
              <Alert variant="info" title="Connect Gemini to run analyses">
                Create a key at Google AI Studio, then add{" "}
                <code className="rounded bg-black/5 px-1 font-mono text-xs">GEMINI_API_KEY</code>{" "}
                to <code className="rounded bg-black/5 px-1 font-mono text-xs">.env</code> and
                restart the dev server.
              </Alert>
            ) : null}
            {error.code === "AI_RATE_LIMITED" ? (
              <Alert variant="warning" title="Gemini is busy">
                Wait a minute, then press Try again. Your uploaded resume is kept, so
                the file is not uploaded again.
              </Alert>
            ) : null}
            {error.code === "PDF_NO_TEXT" ? (
              <Alert variant="info" title="Scanned PDFs are not supported">
                A scanned PDF is an image, so it has no text to read. Export your resume
                as a text-based PDF from your word processor and upload it again.
              </Alert>
            ) : null}
            {error.code === "PDF_PASSWORD_PROTECTED" ? (
              <Alert variant="info" title="Remove the PDF password">
                Password-protected PDFs cannot be opened. Remove the password from the
                file and upload it again.
              </Alert>
            ) : null}
            {docxHint ? (
              <Alert variant={docxHint.variant} title={docxHint.title}>
                {docxHint.message}
              </Alert>
            ) : null}
          </>
        ) : null}

        {phase === "success" && result ? (
          <>
            <SaveNotice saved={result.saved} />
            {result.duplicate ? (
              <Alert variant="info" title="Saved analysis">
                This resume was already analyzed. HireReady AI shows the saved analysis
                instead of calling Gemini again.
              </Alert>
            ) : result.saved ? (
              <Alert variant="success" title="Analysis saved">
                You can find it again on the Results page.
              </Alert>
            ) : null}
            <ResumeAnalysisView result={result.result} />
            <AnalysisNotice />
          </>
        ) : null}
      </div>
    </div>
  );
}
