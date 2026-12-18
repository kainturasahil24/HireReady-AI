import { burnPasswordCheck, hashPassword } from "@/lib/auth/password";
import { getDb } from "@/lib/db";
import { getAppUrl } from "@/lib/env";
import { generateToken, hashToken, TOKEN_EXPIRY } from "@/lib/server/tokens";
import { sendPasswordResetEmail } from "@/lib/server/email";

/**
 * Request a password reset for an email address. Always returns without
 * revealing whether the email exists. Creates a single-use, expiring token
 * and sends the reset email when the account exists.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const db = getDb();
  if (!db) return;

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, email: true },
  });

  // Mitigate the email-enumeration timing side-channel. Spend a similar amount
  // of work whether or not the account exists, without sending email to a
  // non-existent address. burnPasswordCheck runs bcrypt, which dominates the
  // cost of the existing-account path's database writes. Residual timing
  // differences remain because the existing-account path also performs database
  // writes and an awaited email send; a fully reliable fix would require a
  // transactional email outbox, which is outside the current scope.
  if (!user) {
    await burnPasswordCheck("Password123");
    return;
  }

  await burnPasswordCheck("Password123");

  const { raw, hash } = generateToken();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY.passwordReset);

  // Atomically replace any previous unused token so concurrent requests cannot
  // leave multiple valid tokens.
  await db.$transaction(
    async (tx) => {
      await tx.passwordResetToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      });
      await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hash, expiresAt },
      });
    },
    { isolationLevel: "Serializable" },
  );

  const url = `${getAppUrl()}/reset-password?token=${encodeURIComponent(raw)}`;
  await sendPasswordResetEmail(user.email, url);
}

/**
 * Reset a password using a raw token. Returns true only on success. Marks the
 * token used, updates the password, and revokes all active sessions.
 */
export async function resetPassword(
  rawToken: string,
  newPassword: string,
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;

  const hash = hashToken(rawToken);

  // Preliminary read-only validation so invalid/expired/used tokens are
  // rejected before the expensive bcrypt hash is computed.
  const preliminary = await db.passwordResetToken.findUnique({
    where: { tokenHash: hash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });
  const nowPreliminary = Date.now();
  if (
    !preliminary ||
    preliminary.usedAt ||
    preliminary.expiresAt.getTime() <= nowPreliminary
  ) {
    return false;
  }

  const passwordHash = await hashPassword(newPassword);

  return db.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { tokenHash: hash },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });
    if (!record) return false;
    if (record.usedAt) return false;
    const now = Date.now();
    if (record.expiresAt.getTime() <= now) return false;

    const stamp = new Date(now);
    const updated = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: stamp },
    });
    if (updated.count === 0) return false;

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    });
    await tx.session.deleteMany({ where: { userId: record.userId } });
    return true;
  });
}