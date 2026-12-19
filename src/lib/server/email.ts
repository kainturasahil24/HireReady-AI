/**
 * Minimal email message shape. The application builds the HTML and text
 * bodies and passes them here. Provider-specific formatting stays inside
 * the provider implementation.
 */

/** Escape HTML-special characters so dynamic values are safe in HTML bodies. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Result of an email send attempt.
 */
export interface EmailResult {
  ok: boolean;
  error?: string;
}

/**
 * Provider interface. Implementations live below.
 */
export interface EmailProvider {
  send(message: EmailMessage): Promise<EmailResult>;
}

/**
 * Resend provider. Uses the Resend HTTP API directly so no SDK dependency
 * is required. The API key is read from environment variables only.
 */
class ResendProvider implements EmailProvider {
  private apiKey: string;
  private from: string;

  constructor(apiKey: string, from: string) {
    this.apiKey = apiKey;
    this.from = from;
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });

      if (!response.ok) {
        // Log only the status code, never the body or credentials.
        console.error("[email] Resend request failed", {
          status: response.status,
        });
        return { ok: false, error: "Email provider rejected the request." };
      }

      return { ok: true };
    } catch (error) {
      console.error("[email] Resend request error", {
        message: error instanceof Error ? error.message : "unknown",
      });
      return { ok: false, error: "Email provider is unreachable." };
    }
  }
}

/**
 * No-op provider used when email is not configured. Logs a warning but
 * never throws. This keeps development and tests working without a provider.
 */
class NoopProvider implements EmailProvider {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async send(_message: EmailMessage): Promise<EmailResult> {
    // Never log recipient, subject, or message content. Only indicate that
    // delivery is not configured so operators can diagnose the issue.
    console.warn("[email] Email delivery is not configured. Message not sent.");
    return { ok: false, error: "Email is not configured." };
  }
}

import { isSupportedEmailProvider } from "@/lib/env";

let cachedProvider: EmailProvider | null = null;

/**
 * Get the configured email provider. Returns a no-op provider when
 * EMAIL_API_KEY or EMAIL_FROM is missing. The result is cached.
 */
export function getEmailProvider(): EmailProvider {
  if (cachedProvider) return cachedProvider;

  const apiKey = process.env.EMAIL_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  const provider = process.env.EMAIL_PROVIDER?.trim().toLowerCase();

  if (!apiKey || !from) {
    cachedProvider = new NoopProvider();
    return cachedProvider;
  }

  if (!isSupportedEmailProvider(provider)) {
    console.warn("[email] Unknown email provider", { provider });
    cachedProvider = new NoopProvider();
    return cachedProvider;
  }

  cachedProvider = new ResendProvider(apiKey, from);
  return cachedProvider;
}

/**
 * Reset the cached provider. Used by tests.
 */
export function resetEmailProvider(): void {
  cachedProvider = null;
}

/**
 * Send an email verification message.
 * The verification URL must be built by the caller. This function never
 * logs the URL or token.
 */
export async function sendVerificationEmail(
  to: string,
  verificationUrl: string,
): Promise<EmailResult> {
  const provider = getEmailProvider();
  return provider.send({
    to,
    subject: "Verify your HireReady AI email",
    html: `<p>Click the link below to verify your email address.</p><p><a href="${escapeHtml(verificationUrl)}">Verify email</a></p><p>This link expires in 24 hours.</p>`,
    text: `Verify your email: ${verificationUrl}\n\nThis link expires in 24 hours.`,
  });
}

/**
 * Send a password reset message.
 * The reset URL must be built by the caller. This function never logs
 * the URL or token.
 */
export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
): Promise<EmailResult> {
  const provider = getEmailProvider();
  return provider.send({
    to,
    subject: "Reset your HireReady AI password",
    html: `<p>Click the link below to reset your password.</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p><p>This link expires in 1 hour.</p><p>If you did not request this, ignore this email.</p>`,
    text: `Reset your password: ${resetUrl}\n\nThis link expires in 1 hour.\n\nIf you did not request this, ignore this email.`,
  });
}