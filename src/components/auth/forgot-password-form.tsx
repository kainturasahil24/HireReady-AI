"use client";

import * as React from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import { FormField } from "@/components/shared/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import { fieldErrorsFrom, forgotPasswordSchema } from "@/lib/validations/schemas";

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await apiFetch("/api/auth/forgot-password", { method: "POST", body: parsed.data });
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

  return (
    <Card className="border-white/12 bg-white shadow-2xl">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <CardHeader>
          <CardTitle as="h1" className="text-xl">Forgot password</CardTitle>
          <CardDescription>
            Enter your email and we will send a link to reset your password.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {error ? <Alert variant="destructive" title="Request failed">{error}</Alert> : null}
          {success ? (
            <Alert variant="info" title="Check your email">
              If an account exists for that email, a reset link has been sent. The link
              expires in 1 hour.
            </Alert>
          ) : null}
          {!success ? (
            <FormField id="forgot-email" label="Email" error={fieldErrors.email}>
              <Input
                id="forgot-email"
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
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {!success ? (
            <Button type="submit" variant="accent" loading={busy} className="w-full sm:w-auto">
              <Mail aria-hidden />
              {busy ? "Sending…" : "Send reset link"}
            </Button>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Remembered it?{" "}
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}