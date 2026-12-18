"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch, errorMessage } from "@/lib/api-client";

export function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [status, setStatus] = React.useState<"idle" | "loading" | "success" | "error">(
    token ? "loading" : "idle",
  );
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!token) return;
    let active = true;
    void (async () => {
      try {
        await apiFetch("/api/auth/verify-email", { method: "POST", body: { token } });
        if (active) {
          setStatus("success");
          setMessage("Your email has been verified.");
        }
      } catch (caught) {
        if (active) {
          setStatus("error");
          setMessage(errorMessage(caught));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <Card className="border-white/12 bg-white shadow-2xl">
      <CardHeader>
        <CardTitle as="h1" className="text-xl">Verify email</CardTitle>
        <CardDescription>Confirm your email address to secure your account.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {status === "loading" ? (
          <Alert variant="info" title="Verifying…">Please wait.</Alert>
        ) : null}
        {status === "success" ? (
          <Alert variant="info" title="Email verified">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="size-4" aria-hidden />
              {message}
            </span>
          </Alert>
        ) : null}
        {status === "error" ? (
          <Alert variant="destructive" title="Verification failed">{message}</Alert>
        ) : null}
        {status === "idle" ? (
          <Alert variant="info" title="Missing token">
            This verification link is missing or invalid.
          </Alert>
        ) : null}
      </CardContent>
      <div className="px-6 pb-6">
        <Button asChild variant="accent" className="w-full sm:w-auto">
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
        <p className="mt-3 text-sm text-muted-foreground">
          Need a new link? Sign in and use the resend option in settings.
        </p>
      </div>
    </Card>
  );
}