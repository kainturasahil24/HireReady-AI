"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  MessagesSquare,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import { InterviewSummaryView } from "@/components/results/interview-summary-view";
import { BulletList } from "@/components/results/result-parts";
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
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import { useVoiceInterview } from "@/hooks/use-voice-interview";
import type {
  InterviewEvaluation,
  InterviewQuestion,
  InterviewSessionResult,
} from "@/lib/ai/schemas";
import type { ResumeListItem } from "@/lib/api-types";
import { cn } from "@/lib/utils";
import {
  fieldErrorsFrom,
  interviewStartSchema,
  type InterviewDifficulty,
  type InterviewType,
} from "@/lib/validations/schemas";

type Phase = "setup" | "starting" | "in_progress" | "summary";

const TYPES: { value: InterviewType; label: string }[] = [
  { value: "mixed", label: "Mixed interview" },
  { value: "technical", label: "Technical interview" },
  { value: "hr", label: "HR interview" },
  { value: "project", label: "Project-based interview" },
];

const DIFFICULTIES: { value: InterviewDifficulty; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

const COUNTS = ["3", "5", "8"];

const categoryVariant: Record<InterviewQuestion["category"], "default" | "accent" | "warning"> = {
  behavioral: "default",
  technical: "accent",
  situational: "warning",
};

export function MockInterview() {
  const [phase, setPhase] = React.useState<Phase>("setup");

  const [resumes, setResumes] = React.useState<ResumeListItem[]>([]);
  const [resumesLoading, setResumesLoading] = React.useState(true);
  const [resumesError, setResumesError] = React.useState<string | null>(null);

  const [resumeId, setResumeId] = React.useState<string>("");
  const [resumeText, setResumeText] = React.useState("");
  const [usePaste, setUsePaste] = React.useState(false);

  const [jobDescription, setJobDescription] = React.useState("");
  const [jobTitle, setJobTitle] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [role, setRole] = React.useState("");
  const [interviewType, setInterviewType] = React.useState<InterviewType>("mixed");
  const [difficulty, setDifficulty] = React.useState<InterviewDifficulty>("medium");
  const [questionCount, setQuestionCount] = React.useState("5");

  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<{ message: string; code?: string } | null>(null);

  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [question, setQuestion] = React.useState<InterviewQuestion | null>(null);
  const [questionNumber, setQuestionNumber] = React.useState(1);
  const [total, setTotal] = React.useState(5);
  const [answer, setAnswer] = React.useState("");
  const [history, setHistory] = React.useState<{ question: string; answer: string }[]>([]);
  const [evaluations, setEvaluations] = React.useState<InterviewEvaluation[]>([]);
  const [scores, setScores] = React.useState<number[]>([]);
  const [feedback, setFeedback] = React.useState<InterviewEvaluation | null>(null);
  const [finalSummary, setFinalSummary] = React.useState<string | null>(null);
  const [finalReport, setFinalReport] = React.useState<InterviewSessionResult | null>(null);
  const [saved, setSaved] = React.useState<{ id: string | null; saved: boolean } | null>(null);

  const [busy, setBusy] = React.useState(false);
  const answerRef = React.useRef<HTMLTextAreaElement>(null);

  const handleTranscript = React.useCallback((text: string) => {
    setAnswer(text);
  }, []);
  const voice = useVoiceInterview(handleTranscript);

  const spokenQuestionKeyRef = React.useRef<string | null>(null);
  const speakRef = React.useRef(voice.speak);
  const cancelSpeechRef = React.useRef(voice.cancelSpeech);

  React.useEffect(() => {
    speakRef.current = voice.speak;
  }, [voice.speak]);

  React.useEffect(() => {
    cancelSpeechRef.current = voice.cancelSpeech;
  }, [voice.cancelSpeech]);

  React.useEffect(() => {
    if (phase !== "in_progress" || !question) {
      spokenQuestionKeyRef.current = null;
      cancelSpeechRef.current();
      return;
    }

    const questionKey = `${questionNumber}:${question.question}`;
    if (spokenQuestionKeyRef.current === questionKey) {
      return;
    }
    spokenQuestionKeyRef.current = questionKey;
    speakRef.current(question.question);

    return () => {
      cancelSpeechRef.current();
    };
  }, [phase, question, questionNumber]);

  React.useEffect(() => {
    return () => {
      cancelSpeechRef.current();
    };
  }, []);

  // Load resumes.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<ResumeListItem[]>("/api/resumes");
        if (cancelled) return;
        setResumes(data);
        if (data.length > 0) setResumeId(data[0].id);
      } catch (caught) {
        if (cancelled) return;
        setResumesError(errorMessage(caught));
      } finally {
        if (!cancelled) setResumesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const startInterview = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const parsed = interviewStartSchema.safeParse({
      resumeId: usePaste ? undefined : resumeId || undefined,
      resumeText: usePaste ? resumeText : undefined,
      jobDescription: jobDescription || undefined,
      jobTitle: jobTitle || undefined,
      company: company || undefined,
      role: role || undefined,
      interviewType,
      difficulty,
      questionCount,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    setError(null);
    setBusy(true);
    setPhase("starting");
    try {
      const data = await apiFetch<{ question: InterviewQuestion; sessionId: string | null; totalQuestions: number }>(
        "/api/interview/start",
        { method: "POST", body: parsed.data },
      );
      setSessionId(data.sessionId);
      setQuestion(data.question);
      setTotal(data.totalQuestions);
      setQuestionNumber(1);
      setAnswer("");
      setHistory([]);
      setEvaluations([]);
      setScores([]);
      setFeedback(null);
      setFinalSummary(null);
      setFinalReport(null);
      setSaved(null);
      setPhase("in_progress");
      requestAnimationFrame(() => answerRef.current?.focus());
    } catch (caught) {
      setError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
      setPhase("setup");
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!question || !sessionId) return;
    if (answer.trim().length === 0) {
      setFieldErrors({ answer: ["Write an answer before you continue."] });
      return;
    }
    voice.stop();
    setFieldErrors({});
    setError(null);
    setBusy(true);

    try {
      const data = await apiFetch<{
        evaluation: InterviewEvaluation;
        nextQuestion: InterviewQuestion | null;
        finalSummary: string | null;
        isLast: boolean;
      }>("/api/interview/answer", {
        method: "POST",
        body: {
          sessionId,
          answer: answer.trim(),
        },
      });

      const newHistory = [...history, { question: question.question, answer: answer.trim() }];
      const newEvaluations = [...evaluations, data.evaluation];
      const newScores = [...scores, data.evaluation.score];
      setHistory(newHistory);
      setEvaluations(newEvaluations);
      setScores(newScores);
      setAnswer("");

      if (data.isLast || data.nextQuestion === null) {
        setFinalSummary(data.finalSummary);
        // Call finish to get final report.
        try {
          const finishData = await apiFetch<{ result: InterviewSessionResult; saved: { id: string | null; saved: boolean } }>(
            "/api/interview/finish",
            { method: "POST", body: { sessionId } },
          );
          setFinalReport(finishData.result);
          setSaved(finishData.saved);
        } catch (caught) {
          setError({
            message: errorMessage(caught),
            code: caught instanceof ApiRequestError ? caught.code : undefined,
          });
        }
        setFeedback(null);
        setPhase("summary");
      } else {
        setFeedback(data.evaluation);
        setQuestion(data.nextQuestion);
      }
    } catch (caught) {
      setError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const goToNextQuestion = () => {
    setFeedback(null);
    setQuestionNumber((value) => value + 1);
    setError(null);
    requestAnimationFrame(() => answerRef.current?.focus());
  };

  const restart = () => {
    voice.stop();
    voice.cancelSpeech();
    setPhase("setup");
    setSessionId(null);
    setQuestion(null);
    setAnswer("");
    setHistory([]);
    setEvaluations([]);
    setScores([]);
    setFeedback(null);
    setFinalSummary(null);
    setFinalReport(null);
    setSaved(null);
    setError(null);
    setFieldErrors({});
  };

  const answeredCount = history.length;
  const progress = phase === "summary" ? 100 : (answeredCount / total) * 100;

  const summaryResult: InterviewSessionResult | null = finalReport
    ? finalReport
    : phase === "summary"
      ? ({
          role: role.trim() || jobTitle.trim() || "Interview",
          level: "mid",
          focus: "mixed",
          interviewType,
          difficulty,
          averageScore: scores.length ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length) : null,
          finalSummary,
          topicPerformance: [],
          strengths: [],
          weaknesses: [],
          recommendedTopics: [],
          history,
          evaluations,
          scores,
        } as InterviewSessionResult)
      : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {phase === "setup" || phase === "starting" ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
          <Card>
            <form onSubmit={startInterview} noValidate>
              <CardHeader>
                <CardTitle>Set up your mock interview</CardTitle>
                <CardDescription>
                  Choose a resume and job description. The AI personalizes every question.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-1.5">
                  <Label>Resume</Label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant={usePaste ? "outline" : "secondary"}
                      size="sm"
                      onClick={() => setUsePaste(false)}
                    >
                      Uploaded resume
                    </Button>
                    <Button
                      type="button"
                      variant={usePaste ? "secondary" : "outline"}
                      size="sm"
                      onClick={() => setUsePaste(true)}
                    >
                      Paste text
                    </Button>
                  </div>
                </div>

                {usePaste ? (
                  <FormField id="resume-text" label="Resume text" error={fieldErrors.resumeText}>
                    <Textarea
                      id="resume-text"
                      value={resumeText}
                      onChange={(e) => setResumeText(e.target.value)}
                      placeholder="Paste your resume text here…"
                      className="min-h-32"
                    />
                  </FormField>
                ) : (
                  <FormField id="resume-select" label="Uploaded resume" error={fieldErrors.resumeId}>
                    {resumesLoading ? (
                      <p className="text-sm text-muted-foreground">Loading resumes…</p>
                    ) : resumesError ? (
                      <p className="text-sm text-destructive">{resumesError}</p>
                    ) : resumes.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No uploaded resumes. Upload one in Resume Analyzer or paste text above.
                      </p>
                    ) : (
                      <Select value={resumeId} onValueChange={setResumeId}>
                        <SelectTrigger id="resume-select" aria-label="Uploaded resume">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {resumes.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                )}

                <FormField id="job-description" label="Job description (optional)" error={fieldErrors.jobDescription}>
                  <Textarea
                    id="job-description"
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    placeholder="Paste the job description to personalize questions…"
                    className="min-h-32"
                  />
                </FormField>

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField id="job-title" label="Job title (optional)" error={fieldErrors.jobTitle}>
                    <Input
                      id="job-title"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="Frontend Developer"
                    />
                  </FormField>
                  <FormField id="company" label="Company (optional)" error={fieldErrors.company}>
                    <Input
                      id="company"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder="Acme Inc."
                    />
                  </FormField>
                </div>

                <FormField id="role" label="Target role (optional)" error={fieldErrors.role}>
                  <Input
                    id="role"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="Frontend Developer"
                  />
                </FormField>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="interview-type">Interview type</Label>
                    <Select value={interviewType} onValueChange={(v) => setInterviewType(v as InterviewType)}>
                      <SelectTrigger id="interview-type" aria-label="Interview type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="difficulty">Difficulty</Label>
                    <Select value={difficulty} onValueChange={(v) => setDifficulty(v as InterviewDifficulty)}>
                      <SelectTrigger id="difficulty" aria-label="Difficulty">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DIFFICULTIES.map((d) => (
                          <SelectItem key={d.value} value={d.value}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="interview-count">Questions</Label>
                  <Select value={questionCount} onValueChange={setQuestionCount}>
                    <SelectTrigger id="interview-count" aria-label="Number of questions">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTS.map((count) => (
                        <SelectItem key={count} value={count}>
                          {count} questions
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {error ? (
                  <ErrorState
                    title="Could not start the interview"
                    message={error.message}
                    code={error.code}
                    onRetry={() => void startInterview()}
                  />
                ) : null}
              </CardContent>
              <CardFooter>
                <Button type="submit" variant="accent" loading={phase === "starting"} className="w-full sm:w-auto">
                  {phase === "starting" ? (
                    "Preparing questions…"
                  ) : (
                    <>
                      <Play aria-hidden />
                      Start interview
                    </>
                  )}
                </Button>
              </CardFooter>
            </form>
          </Card>

          <EmptyState
            className="lg:min-h-[420px]"
            icon={MessagesSquare}
            title="Practise real interview questions"
            description="The AI asks one question at a time, personalized to your resume and the job. After each answer you get a score, feedback and a sample strong answer."
          />
        </div>
      ) : null}

      {phase === "in_progress" && question ? (
        <div className="space-y-5">
          <Card>
            <CardContent className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="navy" className="bg-navy-900 text-white">
                    Question {questionNumber} of {total}
                  </Badge>
                  <Badge variant={categoryVariant[question.category]} className="capitalize">
                    {question.category}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  {scores.map((score, index) => (
                    <span
                      key={index}
                      title={`Answer ${index + 1} score`}
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-bold",
                        score >= 70
                          ? "bg-emerald-50 text-emerald-700"
                          : score >= 50
                            ? "bg-amber-50 text-amber-700"
                            : "bg-red-50 text-red-700",
                      )}
                    >
                      {score}
                    </span>
                  ))}
                </div>
              </div>
              <Progress value={progress} className="mt-4" />
              <p className="mt-5 text-lg leading-relaxed font-semibold text-navy-900 sm:text-xl">
                {question.question}
              </p>
            </CardContent>
          </Card>

          {feedback ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>Feedback on answer {answeredCount}</CardTitle>
                  <Badge variant={feedback.score >= 70 ? "success" : feedback.score >= 50 ? "warning" : "destructive"}>
                    {feedback.score}/100
                  </Badge>
                </div>
                <CardDescription>
                  Read the feedback, then continue to the next question.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5 sm:grid-cols-2">
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-emerald-700 uppercase">
                    <CheckCircle2 className="size-3.5" aria-hidden /> Correct points
                  </p>
                  <BulletList items={feedback.strengths ?? []} tone="green" emptyText="None recorded." />
                </div>
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-amber-700 uppercase">
                    <TrendingUp className="size-3.5" aria-hidden /> Missing concepts
                  </p>
                  <BulletList items={feedback.missingConcepts ?? []} tone="amber" emptyText="None recorded." />
                </div>
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-red-700 uppercase">
                    <AlertTriangle className="size-3.5" aria-hidden /> Mistakes
                  </p>
                  <BulletList items={feedback.mistakes ?? []} tone="red" emptyText="None recorded." />
                </div>
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-blue-700 uppercase">
                    <BookOpen className="size-3.5" aria-hidden /> Improvement advice
                  </p>
                  <BulletList items={feedback.improvements ?? []} tone="blue" emptyText="None recorded." />
                </div>
                <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-4 sm:col-span-2">
                  <p className="text-[11px] font-semibold tracking-wide text-blue-700 uppercase">
                    Suggested answer
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed">{feedback.modelAnswer}</p>
                </div>
              </CardContent>
              <CardFooter>
                <Button variant="accent" onClick={goToNextQuestion}>
                  {questionNumber >= total ? "View interview summary" : "Next question"}
                  <ArrowRight aria-hidden />
                </Button>
              </CardFooter>
            </Card>
          ) : (
            <Card>
              <form onSubmit={submitAnswer} noValidate>
                <CardHeader>
                  <CardTitle>Your answer</CardTitle>
                  <CardDescription>
                    Answer as you would in a real interview. Use a clear example and your own results.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {voice.supported ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 p-3">
                      <Button type="button" variant={voice.listening ? "destructive" : "outline"} size="sm" onClick={voice.listening ? voice.stop : voice.start} disabled={busy}>
                        {voice.listening ? "Stop mic" : "Start mic"}
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => voice.setMuted(!voice.muted)} disabled={busy}>
                        {voice.muted ? "Unmute voice" : "Mute voice"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={voice.cancelSpeech} disabled={busy}>
                        Stop speech
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => voice.speak(question.question)} disabled={busy}>
                        Replay question
                      </Button>
                      {voice.error ? (
                        <p role="alert" className="w-full text-xs font-medium text-destructive">
                          {voice.error}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Voice input is not supported in this browser. Use the text box.
                    </p>
                  )}
                  <FormField
                    id="interview-answer"
                    label="Answer"
                    hint={`${answer.trim().length.toLocaleString()} / 6,000`}
                    error={fieldErrors.answer}
                  >
                    <Textarea
                      ref={answerRef}
                      id="interview-answer"
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      placeholder="Type your answer here…"
                      className="min-h-44"
                      maxLength={6_000}
                      disabled={busy}
                      aria-invalid={Boolean(fieldErrors.answer)}
                    />
                  </FormField>

                  {error ? (
                    <ErrorState
                      title="Could not evaluate your answer"
                      message={error.message}
                      code={error.code}
                      onRetry={() => void submitAnswer()}
                    />
                  ) : null}
                </CardContent>
                <CardFooter>
                  <Button type="submit" variant="accent" loading={busy} disabled={busy}>
                    {busy ? (
                      "Evaluating your answer…"
                    ) : (
                      <>
                        <Sparkles aria-hidden />
                        Submit answer
                      </>
                    )}
                  </Button>
                  <Button type="button" variant="ghost" onClick={restart} disabled={busy}>
                    <RotateCcw aria-hidden />
                    End interview
                  </Button>
                </CardFooter>
              </form>
            </Card>
          )}

          {busy && !feedback ? (
            <GeneratingState
              title="Evaluating your answer…"
              description="Scoring your response and preparing the next question."
            />
          ) : null}
        </div>
      ) : null}

      {phase === "summary" && summaryResult ? (
        <div className="space-y-5">
          <Alert variant="success" title="Interview complete">
            You answered {answeredCount} of {total} questions.
          </Alert>
          {saved ? <SaveNotice saved={saved.saved} /> : null}
          <InterviewSummaryView result={summaryResult} />
          <div className="flex flex-wrap gap-3">
            <Button variant="accent" onClick={restart}>
              <RotateCcw aria-hidden />
              Start a new interview
            </Button>
            <Button asChild variant="outline">
              <Link href="/dashboard/results?type=MOCK_INTERVIEW">
                <BarChart3 aria-hidden />
                View saved interviews
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
