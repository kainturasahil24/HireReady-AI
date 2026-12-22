"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api-client";
import type { AuthUser } from "@/lib/api-types";

function initials(user: AuthUser): string {
  const source = user.name?.trim() || user.email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "U";
}

/** Shows the signed-in user and signs out. Data comes from /api/auth/me. */
export function UserMenu() {
  const router = useRouter();
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{ user: AuthUser }>("/api/auth/me");
        if (active) setUser(data.user);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await apiFetch<{ signedOut: boolean }>("/api/auth/logout", { method: "POST" });
    } catch {
      // Even if the request fails, send the user back to the sign-in page.
    } finally {
      router.replace("/login");
      router.refresh();
    }
  };

  if (loading) {
    return <Skeleton className="hidden h-9 w-36 rounded-lg sm:block" />;
  }

  if (!user) {
    return (
      <Button variant="outline" size="sm" onClick={() => void signOut()} loading={signingOut}>
        <LogOut aria-hidden />
        <span className="hidden sm:inline">Sign in</span>
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span
        className="hidden max-w-48 items-center gap-2.5 rounded-lg border border-border/80 bg-muted/35 py-1 pr-3 pl-1 md:flex"
        title={user.email}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-navy-900 text-[11px] font-semibold tracking-wide text-white">
          {initials(user)}
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-xs font-semibold text-navy-900">
            {user.name ?? "Signed in"}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">{user.email}</span>
        </span>
      </span>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => void signOut()}
        loading={signingOut}
        aria-label="Sign out"
        title="Sign out"
        className="size-9"
      >
        <LogOut aria-hidden />
      </Button>
    </div>
  );
}
