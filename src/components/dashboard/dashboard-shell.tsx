"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Plus } from "lucide-react";
import { Sidebar, SidebarNav } from "@/components/dashboard/sidebar";
import { UserMenu } from "@/components/dashboard/user-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { findNavTitle } from "@/lib/navigation";

/** Current section title. Uses the pathname, so it sits behind Suspense. */
function TopbarTitle() {
  const pathname = usePathname();
  return (
    <p className="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em] text-navy-900">
      {findNavTitle(pathname)}
    </p>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Mobile sidebar */}
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menuButtonRef.current?.focus();
          }}
        >
          <DialogTitle className="sr-only">Dashboard navigation</DialogTitle>
          <div className="h-full bg-navy-950">
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </div>
        </DialogContent>
      </Dialog>

      <div className="flex min-h-screen w-full min-w-0 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border/80 bg-card/85 px-4 backdrop-blur-xl sm:gap-3 sm:px-6 lg:px-8">
          <Button
            ref={menuButtonRef}
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
          >
            <Menu />
          </Button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span
              aria-hidden
              className="hidden h-8 w-1 shrink-0 rounded-full bg-[linear-gradient(180deg,#2563eb,#7c3aed)] sm:block"
            />
            <div className="min-w-0">
              <React.Suspense fallback={<span className="block h-4 w-28 animate-pulse rounded bg-muted" />}>
                <TopbarTitle />
              </React.Suspense>
              <p className="hidden text-[11px] leading-4 font-semibold tracking-[0.12em] text-muted-foreground uppercase sm:block">
                HireReady AI workspace
              </p>
            </div>
          </div>
          <UserMenu />
          <span aria-hidden className="hidden h-6 w-px bg-border sm:block" />
          <Button asChild variant="accent" size="sm" className="h-9 px-3.5">
            <Link href="/dashboard/resume-analyzer">
              <Plus aria-hidden />
              <span className="hidden sm:inline">New analysis</span>
              <span className="sm:hidden">Analyze</span>
            </Link>
          </Button>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1320px] flex-1 px-4 py-6 sm:px-6 sm:py-7 lg:px-8 lg:py-8">
          {children}
        </main>

        <footer className="border-t border-border/80 px-4 py-5 text-center text-xs leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
          HireReady AI · AI output is a draft. Review it before you use it.
        </footer>
      </div>
    </div>
  );
}
