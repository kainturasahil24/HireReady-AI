import Link from "next/link";
import { Logo } from "@/components/shared/logo";

const TOOL_LINKS = [
  { label: "Resume Analyzer", href: "/dashboard/resume-analyzer" },
  { label: "Job Matcher", href: "/dashboard/job-matcher" },
  { label: "Resume Improver", href: "/dashboard/resume-improver" },
  { label: "AI Mock Interview", href: "/dashboard/mock-interview" },
  { label: "Career Roadmap", href: "/dashboard/career-roadmap" },
];

const APP_LINKS = [
  { label: "Overview", href: "/dashboard" },
  { label: "Results", href: "/dashboard/results" },
  { label: "Settings", href: "/dashboard/settings" },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-white/10 bg-navy-950 text-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div>
          <Logo variant="dark" />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/60">
            AI-powered career preparation: resume analysis, job matching, resume
            rewriting, mock interviews and career roadmaps.
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-white/60 uppercase">
            AI tools
          </p>
          <ul className="mt-5 space-y-3">
            {TOOL_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-sm text-white/70 transition-colors hover:text-white"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-white/60 uppercase">
            Workspace
          </p>
          <ul className="mt-5 space-y-3">
            {APP_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-sm text-white/70 transition-colors hover:text-white"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-white/55 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© 2026 HireReady AI. Built for career preparation.</p>
          <p>AI output is a draft. Always review results before you apply.</p>
        </div>
      </div>
    </footer>
  );
}
