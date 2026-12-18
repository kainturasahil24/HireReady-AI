"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn, ShieldCheck, UserPlus } from "lucide-react";
import { ErrorState } from "@/components/shared/error-state";
import { FormField } from "@/components/shared/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { AuthUser } from "@/lib/api-types";
import {
  fieldErrorsFrom,
  loginSchema,
  signupSchema,
} from "@/lib/validations/schemas";

type Mode = "login" | "signup";

/** Only allow internal dashboard paths after sign-in. */
function safeNextPath(): string {
  if (typeof window === "undefined") return "/dashboard";
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  if (!next.startsWith("/dashboard")) return "/dashboard";
  return next;
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const isSignup = mode === "signup";

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<{ message: string; code?: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsed = isSignup
      ? signupSchema.safeParse({ name, email, password })
      : loginSchema.safeParse({ email, password });

    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    setBusy(true);

    try {
      await apiFetch<{ user: AuthUser }>(
        isSignup ? "/api/auth/signup" : "/api/auth/login",
        { method: "POST", body: parsed.data },
      );
      router.replace(safeNextPath());
      router.refresh();
    } catch (caught) {
      setError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
      if (caught instanceof ApiRequestError && caught.fieldErrors) {
        setFieldErrors(caught.fieldErrors);
      }
      setBusy(false);
    }
  };

  return (
    <Card className="border-white/12 bg-white shadow-2xl">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <CardHeader>
          <CardTitle as="h1" className="text-xl">
            {isSignup ? "Create your account" : "Welcome back"}
          </CardTitle>
          <CardDescription>
            {isSignup
              ? "Your resumes, reports and interview practice are saved to your private account."
              : "Sign in to open your dashboard, results and saved roadmaps."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {error ? (
            <ErrorState
              title={
                error.code === "INVALID_CREDENTIALS"
                  ? "Sign-in failed"
                  : error.code === "SIGNUP_FAILED"
                    ? "Could not create account"
                    : "Request failed"
              }
              message={error.message}
              code={error.code}
            />
          ) : null}

          {isSignup ? (
            <FormField id="auth-name" label="Full name" optional error={fieldErrors.name}>
              <Input
                id="auth-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Alex Morgan"
                maxLength={100}
                autoComplete="name"
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>
          ) : null}

          <FormField id="auth-email" label="Email" error={fieldErrors.email}>
            <Input
              id="auth-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="alex@example.com"
              maxLength={254}
              autoComplete="email"
              required
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </FormField>

          <FormField
            id="auth-password"
            label="Password"
            hint={isSignup ? "At least 8 characters, with a letter and a number" : undefined}
            error={fieldErrors.password}
          >
            <Input
              id="auth-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSignup ? "Create a strong password" : "Your password"}
              maxLength={72}
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              aria-invalid={Boolean(fieldErrors.password)}
            />
          </FormField>

          {isSignup ? (
            <Alert variant="info" title="Privacy">
              We store only a one-way hash of your password. We never show it on any
              screen or send it back to the browser.
            </Alert>
          ) : (
            <p className="text-right text-sm">
              <Link href="/forgot-password" className="font-semibold text-primary hover:underline">
                Forgot password?
              </Link>
            </p>
          )}
        </CardContent>

        <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button type="submit" variant="accent" loading={busy} className="w-full sm:w-auto">
            {isSignup ? (
              <>
                <UserPlus aria-hidden />
                {busy ? "Creating account…" : "Create account"}
              </>
            ) : (
              <>
                <LogIn aria-hidden />
                {busy ? "Signing in…" : "Sign in"}
              </>
            )}
          </Button>
          <p className="text-sm text-muted-foreground">
            {isSignup ? (
              <>
                Already have an account?{" "}
                <Link href="/login" className="font-semibold text-primary hover:underline">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New to HireReady?{" "}
                <Link href="/signup" className="font-semibold text-primary hover:underline">
                  Create an account
                </Link>
              </>
            )}
          </p>
          <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
            <ShieldCheck className="size-3.5" aria-hidden />
            Secure session
          </span>
        </CardFooter>
      </form>
    </Card>
  );
}
