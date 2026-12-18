"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Lock } from "lucide-react";
import { FormField } from "@/components/shared/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import { fieldErrorsFrom, resetPasswordSchema } from "@/lib/validations/schemas";

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setFieldErrors({ password: ["Passwords do not match."] });
      return;
    }
    const parsed = resetPasswordSchema.safeParse({ token, password });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await apiFetch("/api/auth/reset-password", { method: "POST", body: parsed.data });
      setSuccess(true);
    } catch (caught) {
      setError(errorMessage(caught));
      if (caught instanceof ApiRequestError && caught.fieldErrors) {
        setFieldErrors(caught.fieldErrors);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <Card className="border-white/12 bg-white shadow-2xl">
        <CardHeader>
          <CardTitle as="h1" className="text-xl">Reset password</CardTitle>
          <CardDescription>This reset link is missing or invalid.</CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/forgot-password" className="font-semibold text-primary hover:underline">
            Request a new link
          </Link>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="border-white/12 bg-white shadow-2xl">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <CardHeader>
          <CardTitle as="h1" className="text-xl">Reset password</CardTitle>
          <CardDescription>Choose a new password for your account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {error ? <Alert variant="destructive" title="Reset failed">{error}</Alert> : null}
          {success ? (
            <Alert variant="info" title="Password updated">
              Your password has been reset. All active sessions have been signed out.
            </Alert>
          ) : null}
          {!success ? (
            <>
              <FormField id="reset-password" label="New password" error={fieldErrors.password}>
                <Input
                  id="reset-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Create a strong password"
                  maxLength={72}
                  autoComplete="new-password"
                  required
                  aria-invalid={Boolean(fieldErrors.password)}
                />
              </FormField>
              <FormField id="reset-confirm" label="Confirm password">
                <Input
                  id="reset-confirm"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Repeat the password"
                  maxLength={72}
                  autoComplete="new-password"
                  required
                />
              </FormField>
            </>
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {!success ? (
            <Button type="submit" variant="accent" loading={busy} className="w-full sm:w-auto">
              <Lock aria-hidden />
              {busy ? "Resetting…" : "Reset password"}
            </Button>
          ) : (
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Sign in
            </Link>
          )}
        </CardFooter>
      </form>
    </Card>
  );
}