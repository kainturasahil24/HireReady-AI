"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Mail, RefreshCw, Save, ServerCog, UserRound, XCircle } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FormField } from "@/components/shared/form-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { Settings, SystemStatus } from "@/lib/api-types";
import {
  fieldErrorsFrom,
  settingsSchema,
  type ExperienceLevel,
} from "@/lib/validations/schemas";

type FormState = {
  fullName: string;
  email: string;
  targetRole: string;
  experienceLevel: ExperienceLevel;
  weeklyHours: string;
  emailUpdates: boolean;
  interviewReminders: boolean;
};

const EMPTY_FORM: FormState = {
  fullName: "",
  email: "",
  targetRole: "",
  experienceLevel: "mid",
  weeklyHours: "5",
  emailUpdates: false,
  interviewReminders: true,
};

const LEVELS: { value: ExperienceLevel; label: string }[] = [
  { value: "entry", label: "Entry level" },
  { value: "mid", label: "Mid level" },
  { value: "senior", label: "Senior level" },
];

function formFromSettings(settings: Settings | null): FormState {
  if (!settings) return EMPTY_FORM;
  return {
    fullName: settings.fullName ?? "",
    email: settings.email ?? "",
    targetRole: settings.targetRole ?? "",
    experienceLevel: settings.experienceLevel,
    weeklyHours: String(settings.weeklyHours),
    emailUpdates: settings.emailUpdates,
    interviewReminders: settings.interviewReminders,
  };
}

function StatusRow({
  label,
  ok,
  okText,
  failText,
}: {
  label: string;
  ok: boolean;
  okText: string;
  failText: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{ok ? okText : failText}</p>
      </div>
      <Badge variant={ok ? "success" : "warning"} className="shrink-0">
        {ok ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
        {ok ? "Ready" : "Not configured"}
      </Badge>
    </div>
  );
}

export function SettingsForm() {
  const router = useRouter();
  const [status, setStatus] = React.useState<SystemStatus | null>(null);
  const [statusError, setStatusError] = React.useState<string | null>(null);

  const [form, setForm] = React.useState<FormState>(EMPTY_FORM);
  const [savedSettings, setSavedSettings] = React.useState<Settings | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{ message: string; code?: string } | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [saveError, setSaveError] = React.useState<{ message: string; code?: string } | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [deletePassword, setDeletePassword] = React.useState("");
  const [deleteConfirm, setDeleteConfirm] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<{ message: string; code?: string } | null>(
    null,
  );

  const [emailVerifiedAt, setEmailVerifiedAt] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);
  const [resendMessage, setResendMessage] = React.useState<string | null>(null);

  const loadSettings = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await apiFetch<{ settings: Settings | null }>("/api/settings");
      setSavedSettings(result.settings);
      setForm(formFromSettings(result.settings));
      try {
        const me = await apiFetch<{ user: { emailVerifiedAt: string | null } }>("/api/auth/me");
        setEmailVerifiedAt(me.user.emailVerifiedAt);
      } catch {
        // ignore
      }
    } catch (caught) {
      setLoadError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await apiFetch<SystemStatus>("/api/health");
        if (active) setStatus(result);
      } catch (caught) {
        if (active) {
          setStatus(null);
          setStatusError(errorMessage(caught));
        }
      }
      try {
        const me = await apiFetch<{ user: { emailVerifiedAt: string | null } }>("/api/auth/me");
        if (active) setEmailVerifiedAt(me.user.emailVerifiedAt);
      } catch {
        // Ignore; verification status is optional.
      }
      try {
        const result = await apiFetch<{ settings: Settings | null }>("/api/settings");
        if (!active) return;
        setSavedSettings(result.settings);
        setForm(formFromSettings(result.settings));
      } catch (caught) {
        if (!active) return;
        setLoadError({
          message: errorMessage(caught),
          code: caught instanceof ApiRequestError ? caught.code : undefined,
        });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const parsed = settingsSchema.safeParse(form);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      setSaveError(null);
      return;
    }
    setFieldErrors({});
    setSaveError(null);
    setSaving(true);
    try {
      const result = await apiFetch<{ settings: Settings }>("/api/settings", {
        method: "PUT",
        body: parsed.data,
      });
      setSavedSettings(result.settings);
      setForm(formFromSettings(result.settings));
      toast.success("Settings saved");
    } catch (caught) {
      setSaveError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
      if (caught instanceof ApiRequestError && caught.fieldErrors) {
        setFieldErrors(caught.fieldErrors);
      }
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setForm(formFromSettings(savedSettings));
    setFieldErrors({});
    setSaveError(null);
  };

  const resendVerification = async () => {
    setResendMessage(null);
    setResending(true);
    try {
      const result = await apiFetch<{ sent: boolean; error?: string }>(
        "/api/auth/resend-verification",
        { method: "POST" },
      );
      if (result.sent) {
        setResendMessage("Verification email sent. Check your inbox.");
      } else {
        setResendMessage(result.error ?? "Could not send verification email.");
      }
    } catch (caught) {
      setResendMessage(errorMessage(caught));
    } finally {
      setResending(false);
    }
  };

  const deleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!deleteConfirm) {
      setDeleteError({ message: "Confirm that you understand this cannot be undone." });
      return;
    }
    setDeleteError(null);
    setDeleting(true);
    try {
      await apiFetch("/api/settings", {
        method: "DELETE",
        body: { password: deletePassword },
      });
      toast.success("Account deleted");
      router.push("/login");
      router.refresh();
    } catch (caught) {
      setDeleteError({
        message: errorMessage(caught),
        code: caught instanceof ApiRequestError ? caught.code : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,360px)] xl:items-start">
      <Card>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="size-[18px] text-primary" aria-hidden />
              Profile and preferences
            </CardTitle>
            <CardDescription>
              These details help personalise your AI results and are stored in your
              PostgreSQL database.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {loading ? (
              <div className="space-y-4" aria-busy="true" aria-label="Loading settings">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              </div>
            ) : null}

            {!loading && loadError ? (
              <div className="space-y-3">
                <ErrorState
                  title="Settings could not be loaded"
                  message={loadError.message}
                  code={loadError.code}
                  onRetry={() => void loadSettings()}
                />
                {loadError.code === "DATABASE_NOT_CONFIGURED" ? (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Settings need PostgreSQL. Add{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">DATABASE_URL</code>{" "}
                    to{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">.env.local</code>{" "}
                    and run{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">npx prisma migrate dev</code>.
                  </p>
                ) : null}
              </div>
            ) : null}

            {!loading && !loadError ? (
              <>
                {saveError ? (
                  <ErrorState
                    title="Settings were not saved"
                    message={saveError.message}
                    code={saveError.code}
                    onRetry={() => void submit()}
                  />
                ) : null}

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField id="settings-name" label="Full name" optional error={fieldErrors.fullName}>
                    <Input
                      id="settings-name"
                      value={form.fullName}
                      onChange={(event) => update("fullName", event.target.value)}
                      placeholder="Alex Morgan"
                      maxLength={100}
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.fullName)}
                    />
                  </FormField>
                  <FormField id="settings-email" label="Email" optional error={fieldErrors.email}>
                    <Input
                      id="settings-email"
                      type="email"
                      value={form.email}
                      onChange={(event) => update("email", event.target.value)}
                      placeholder="alex@example.com"
                      maxLength={200}
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                    />
                  </FormField>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField
                    id="settings-role"
                    label="Target role"
                    optional
                    hint="Used as a default in AI tools"
                    error={fieldErrors.targetRole}
                  >
                    <Input
                      id="settings-role"
                      value={form.targetRole}
                      onChange={(event) => update("targetRole", event.target.value)}
                      placeholder="Product Designer"
                      maxLength={100}
                      aria-invalid={Boolean(fieldErrors.targetRole)}
                    />
                  </FormField>

                  <div className="space-y-1.5">
                    <Label htmlFor="settings-level">Experience level</Label>
                    <Select
                      value={form.experienceLevel}
                      onValueChange={(value) => update("experienceLevel", value as ExperienceLevel)}
                    >
                      <SelectTrigger id="settings-level" aria-label="Experience level">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LEVELS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <FormField
                  id="settings-hours"
                  label="Weekly study hours"
                  hint="1 to 60 hours"
                  error={fieldErrors.weeklyHours}
                >
                  <Input
                    id="settings-hours"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={60}
                    value={form.weeklyHours}
                    onChange={(event) => update("weeklyHours", event.target.value)}
                    aria-invalid={Boolean(fieldErrors.weeklyHours)}
                  />
                </FormField>

                <Separator />

                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label htmlFor="settings-email-updates">Email updates</Label>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Receive tips and product updates. Email sending is not connected yet.
                      </p>
                    </div>
                    <Switch
                      id="settings-email-updates"
                      checked={form.emailUpdates}
                      onCheckedChange={(checked) => update("emailUpdates", checked)}
                    />
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label htmlFor="settings-reminders">Interview reminders</Label>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Remind me to practise before an interview. Reminders are not sent yet.
                      </p>
                    </div>
                    <Switch
                      id="settings-reminders"
                      checked={form.interviewReminders}
                      onCheckedChange={(checked) => update("interviewReminders", checked)}
                    />
                  </div>
                </div>
              </>
            ) : null}
          </CardContent>
          <CardFooter>
            <Button
              type="submit"
              variant="accent"
              loading={saving}
              disabled={loading || Boolean(loadError) || saving}
            >
              <Save aria-hidden />
              {saving ? "Saving…" : "Save settings"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={resetForm}
              disabled={loading || Boolean(loadError) || saving}
            >
              <RefreshCw aria-hidden />
              Reset
            </Button>
            {savedSettings?.updatedAt ? (
              <span className="ml-auto text-xs text-muted-foreground">
                Last saved {new Date(savedSettings.updatedAt).toLocaleString("en")}
              </span>
            ) : null}
          </CardFooter>
        </form>
      </Card>

      <div className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ServerCog className="size-[18px] text-primary" aria-hidden />
              System status
            </CardTitle>
            <CardDescription>
              Server-side configuration. Secret values never reach the browser.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {statusError ? (
              <Alert variant="destructive" title="Status check failed">
                {statusError}
              </Alert>
            ) : !status ? (
              <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : (
              <div className="divide-y divide-border">
                <StatusRow
                  label="Gemini AI"
                  ok={status.aiConfigured}
                  okText="GEMINI_API_KEY is set on the server."
                  failText="Add GEMINI_API_KEY to .env.local to run AI workflows."
                />
                <StatusRow
                  label="PostgreSQL database"
                  ok={status.databaseConfigured}
                  okText="DATABASE_URL is set. Results can be saved."
                  failText="Add DATABASE_URL to save results, settings and roadmaps."
                />
                <div className="flex items-center justify-between gap-3 pt-3">
                  <p className="text-sm font-medium">Model</p>
                  <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs">
                    {status.model}
                  </code>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="size-[18px] text-primary" aria-hidden />
              Email verification
            </CardTitle>
            <CardDescription>
              Verify your email to secure your account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {emailVerifiedAt ? (
              <Alert variant="info" title="Verified">
                Your email was verified on {new Date(emailVerifiedAt).toLocaleString("en")}.
              </Alert>
            ) : (
              <>
                <Alert variant="warning" title="Not verified">
                  Your email is not verified yet.
                </Alert>
                {resendMessage ? (
                  <p className="text-sm text-muted-foreground">{resendMessage}</p>
                ) : null}
                <Button
                  type="button"
                  variant="accent"
                  loading={resending}
                  onClick={() => void resendVerification()}
                  disabled={resending}
                >
                  {resending ? "Sending…" : "Resend verification email"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-transparent bg-navy-900 text-white">
          <CardContent className="p-5">
            <p className="text-sm font-semibold">About your account</p>
            <p className="mt-1.5 text-xs leading-relaxed text-white/65">
              Your resumes, analysis results, interview sessions and roadmaps are
              private to your account. Sign out from the top bar to switch accounts.
            </p>
          </CardContent>
        </Card>

        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              Delete account
            </CardTitle>
            <CardDescription>
              This permanently deletes your account and all saved data. This action
              cannot be undone.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void deleteAccount(event)} className="space-y-4">
              {deleteError ? (
                <Alert variant="destructive" title="Account was not deleted">
                  {deleteError.message}
                </Alert>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="delete-password">Password</Label>
                <Input
                  id="delete-password"
                  type="password"
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={deleteConfirm}
                  onChange={(event) => setDeleteConfirm(event.target.checked)}
                  className="mt-1"
                />
                <span>
                  I understand this will permanently delete my account and data.
                </span>
              </label>
              <Button
                type="submit"
                variant="destructive"
                loading={deleting}
                disabled={deleting || !deletePassword || !deleteConfirm}
              >
                {deleting ? "Deleting…" : "Delete my account"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {!loading && !loadError && !savedSettings ? (
          <EmptyState
            icon={UserRound}
            title="No profile saved yet"
            description="Fill in the form and press Save settings to create your profile."
            className="py-8"
          />
        ) : null}
      </div>
    </div>
  );
}
