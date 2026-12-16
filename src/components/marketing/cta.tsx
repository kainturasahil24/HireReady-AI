import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CallToAction() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
      <div className="relative overflow-hidden rounded-3xl bg-navy-950 px-6 py-14 text-center text-white shadow-2xl sm:px-12 sm:py-16">
        <div className="hero-glow absolute inset-0" aria-hidden />
        <div className="bg-grid-navy absolute inset-0 [mask-image:radial-gradient(70%_80%_at_50%_50%,black,transparent)]" aria-hidden />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Ready to become hire-ready?
          </h2>
          <p className="mt-4 text-base leading-relaxed text-white/70">
            Bring your resume and a target role. HireReady AI shows you exactly what to
            fix, what to practise and what to learn next.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild variant="accent" size="lg">
              <Link href="/dashboard/resume-analyzer">
                <Sparkles aria-hidden />
                Analyze my resume
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-white/15 bg-white/5 text-white hover:bg-white/10"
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
