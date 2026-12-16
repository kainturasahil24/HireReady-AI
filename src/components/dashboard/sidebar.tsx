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
      className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-3 py-5"
    >
      {dashboardNav.map((group) => (
        <div key={group.label}>
          <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.14em] text-white/40 uppercase">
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
                      "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-gradient-to-r from-blue-500/25 to-purple-500/20 text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]"
                        : "text-white/65 hover:bg-white/8 hover:text-white",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-[18px] shrink-0 transition-colors",
                        active
                          ? "text-blue-300"
                          : "text-white/45 group-hover:text-white/80",
                      )}
                      aria-hidden
                    />
                    <span className="truncate">{item.title}</span>
                    {active ? (
                      <span className="ml-auto size-1.5 rounded-full bg-gradient-to-r from-blue-400 to-purple-400" />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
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
      <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-5">
        <Logo variant="dark" href="/" />
      </div>

      <React.Suspense fallback={<NavGroups pathname={null} onNavigate={onNavigate} />}>
        <ActiveNavGroups onNavigate={onNavigate} />
      </React.Suspense>

      <div className="shrink-0 border-t border-white/10 p-3">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="size-4 text-purple-300" aria-hidden />
            Powered by Gemini
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-white/55">
            AI results are drafts. Always review them before you apply.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <div className="h-full bg-navy-900 bg-[radial-gradient(120%_60%_at_0%_0%,rgb(37_99_235/0.22),transparent_60%)]">
      <SidebarNav />
    </div>
  );
}
