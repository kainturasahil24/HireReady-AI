"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { dashboardNav, isActivePath } from "@/lib/navigation";
import { cn } from "@/lib/utils";

function NavGroups({
  pathname,
  onNavigate,
}: {
  pathname: string | null;
  onNavigate?: () => void;
}) {
  return (
    <nav
      aria-label="Dashboard"
      className="scrollbar-thin flex-1 overflow-y-auto px-3 py-6"
    >
      <div className="space-y-8">
        {dashboardNav.map((group) => (
          <div key={group.label}>
            <p className="flex items-center gap-2 px-3 pb-2.5 text-[11px] leading-4 font-semibold tracking-[0.14em] text-white/55 uppercase">
              <span aria-hidden className="h-px w-3 bg-blue-400/60" />
              {group.label}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const active = pathname ? isActivePath(pathname, item.href) : false;
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-blue-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-navy-950 focus-visible:outline-none",
                        active
                          ? "bg-[linear-gradient(90deg,rgb(59_130_246/0.22),rgb(59_130_246/0.06))] font-semibold text-white shadow-[inset_0_0_0_1px_rgb(96_165_250/0.2)]"
                          : "text-white/70 hover:bg-white/[0.055] hover:text-white",
                      )}
                    >
                      {active ? (
                        <span
                          className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-blue-400"
                          aria-hidden
                        />
                      ) : null}
                      <Icon
                        className={cn(
                          "size-[18px] shrink-0 transition-colors",
                          active
                            ? "text-blue-300"
                            : "text-white/50 group-hover:text-white/85",
                        )}
                        aria-hidden
                      />
                      <span className="truncate">{item.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

/** Reads the current path so the active link can be highlighted. */
function ActiveNavGroups({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return <NavGroups pathname={pathname} onNavigate={onNavigate} />;
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[72px] shrink-0 items-center border-b border-white/10 bg-white/[0.02] px-5">
        <Logo variant="dark" href="/" />
      </div>

      <React.Suspense fallback={<NavGroups pathname={null} onNavigate={onNavigate} />}>
        <ActiveNavGroups onNavigate={onNavigate} />
      </React.Suspense>

      <div className="shrink-0 border-t border-white/10 p-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-blue-400/20 bg-blue-500/15 text-blue-300">
              <Sparkles className="size-3.5" aria-hidden />
            </span>
            Powered by Gemini
          </div>
          <p className="mt-2 text-xs leading-relaxed text-white/60">
            AI results are drafts. Always review them before you apply.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <div className="h-full border-r border-white/5 bg-navy-950 bg-[radial-gradient(120%_70%_at_0%_0%,rgb(29_78_216/0.16),transparent_55%)]">
      <SidebarNav />
    </div>
  );
}
