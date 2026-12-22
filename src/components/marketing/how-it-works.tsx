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
    <section id="how-it-works" className="scroll-mt-20 border-y border-border/70 bg-[#eef3fb]">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="flex items-center justify-center gap-2.5 text-xs font-semibold tracking-[0.16em] text-accent-hover uppercase">
            <span aria-hidden className="h-px w-5 bg-accent/50" />
            How it works
            <span aria-hidden className="h-px w-5 bg-accent/50" />
          </p>
          <h2 className="mt-4 text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-navy-900 text-balance sm:text-4xl">
            From raw resume text to a clear action plan
          </h2>
        </div>

        <ol className="relative mt-14 grid gap-10 lg:grid-cols-3 lg:gap-0">
          <span
            aria-hidden
            className="absolute top-7 right-[16.66%] left-[16.66%] hidden border-t border-dashed border-border-strong lg:block"
          />
          {STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.step}
                className="relative flex flex-col items-center px-2 text-center lg:px-8"
              >
                <span className="relative z-10 flex size-14 shrink-0 items-center justify-center rounded-2xl bg-navy-950 text-blue-300 shadow-[var(--shadow-md)]">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="mt-5 font-mono text-xs font-semibold tracking-[0.18em] text-primary">
                  {item.step}
                </span>
                <h3 className="mt-2 text-lg font-semibold tracking-[-0.015em] text-navy-900">
                  {item.title}
                </h3>
                <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </li>
            );
          })}
        </ol>

        <div className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild variant="accent" size="lg">
            <Link href="/dashboard/resume-analyzer">Start free analysis</Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="bg-card">
            <Link href="/dashboard/settings">Check system status</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
