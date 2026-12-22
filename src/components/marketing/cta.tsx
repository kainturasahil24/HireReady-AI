import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CallToAction() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
      <div className="relative overflow-hidden rounded-2xl bg-navy-950 px-6 py-12 text-white shadow-[var(--shadow-md)] sm:px-10 sm:py-14 lg:px-14">
        <div
          aria-hidden
          className="bg-grid-navy pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom_right,black,transparent_75%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full bg-blue-600/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-28 left-1/4 size-64 rounded-full bg-purple-600/15 blur-3xl"
        />

        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h2 className="text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-4xl">
              Ready to become hire-ready?
            </h2>
            <p className="mt-4 text-base leading-relaxed text-white/70">
              Bring your resume and a target role. HireReady AI shows you exactly what to
              fix, what to practise and what to learn next.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
            <Button
              asChild
              variant="outline"
              size="lg"
              className="border-transparent bg-white text-navy-900 shadow-[var(--shadow-md)] hover:border-transparent hover:bg-blue-50 hover:text-navy-900 active:bg-blue-100"
            >
              <Link href="/dashboard/resume-analyzer">
                <Sparkles className="text-primary" aria-hidden />
                Analyze my resume
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-white/15 bg-white/[0.04] text-white hover:border-white/25 hover:bg-white/[0.08]"
            >
              <Link href="/dashboard">
                Go to dashboard
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
