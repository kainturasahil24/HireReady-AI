import Link from "next/link";
import { ClipboardPaste, LineChart, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const STEPS = [
  {
    icon: ClipboardPaste,
    step: "01",
    title: "Paste your content",
    body: "Drop in your resume text or a job description. Inputs are validated before anything is sent to the AI.",
  },
  {
    icon: Sparkles,
    step: "02",
    title: "Run a real AI analysis",
    body: "Gemini analyzes your text on the server and returns structured, specific feedback. Scores are validated, never invented.",
  },
  {
    icon: LineChart,
    step: "03",
    title: "Save, review and improve",
    body: "Results are saved to your workspace. Track your score trend, fix the gaps and practise again.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 border-y border-border bg-card">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold tracking-[0.16em] text-accent uppercase">
            How it works
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 text-balance sm:text-4xl">
            From raw resume text to a clear action plan
          </h2>
        </div>

        <ol className="mt-14 grid gap-6 lg:grid-cols-3">
          {STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.step}
                className="relative rounded-2xl border border-border bg-background/60 p-6"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent text-white shadow-md shadow-indigo-500/25">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="font-mono text-sm font-semibold text-muted-foreground/60">
                    {item.step}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-semibold tracking-tight text-navy-900">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
              </li>
            );
          })}
        </ol>

        <div className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild variant="accent" size="lg">
            <Link href="/dashboard/resume-analyzer">Start free analysis</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/dashboard/settings">Check system status</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
