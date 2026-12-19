import { getDb } from "@/lib/db";
import { getAppUrl, isEmailConfigured } from "@/lib/env";
import { generateToken, hashToken, TOKEN_EXPIRY } from "@/lib/server/tokens";
import { sendVerificationEmail } from "@/lib/server/email";

const EXPIRED_TOKEN_CLEANUP_BATCH = 100;

type Database = NonNullable<ReturnType<typeof getDb>>;

async function cleanupExpiredVerificationTokens(db: Database): Promise<void> {
  const expired = await db.emailVerificationToken.findMany({
    where: { expiresAt: { lt: new Date() } },
    select: { id: true },
    take: EXPIRED_TOKEN_CLEANUP_BATCH,
    orderBy: { expiresAt: "asc" },
  });

  if (expired.length === 0) return;

  await db.emailVerificationToken.deleteMany({
    where: { id: { in: expired.map((token) => token.id) } },
  });
}

export type IssueResult = { ok: boolean; error?: string };

/**
 * Create a fresh verification token for a user, store only its hash, and send
 * the verification email. Any previous unused tokens for the user are removed
 * so only the latest link works.
 */
export async function issueVerificationEmail(userId: string): Promise<IssueResult> {
  const db = getDb();
  if (!db) {
    return { ok: false, error: "Database is not configured." };
  }

  // Remove a bounded batch of expired tokens before doing any work. This keeps
  // cleanup safe and avoids scanning the whole table.
  await cleanupExpiredVerificationTokens(db);

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    return { ok: false, error: "User not found." };
  }

  // Do not create or store a token when email delivery is not configured.
  if (!isEmailConfigured()) {
    return { ok: false, error: "Email is not configured." };
  }

  // Fail safely when production has no valid public origin instead of building
  // a localhost verification link.
  let appUrl: string;
  try {
    appUrl = getAppUrl();
  } catch {
    console.error("[email-verification] APP_URL is not configured for production.");
    return { ok: false, error: "Email could not be sent." };
  }

  const { raw, hash } = generateToken();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY.emailVerification);

  // Atomically replace any previous unused token so concurrent requests cannot
  // leave multiple valid tokens.
  await db.$transaction(
    async (tx) => {
      await tx.emailVerificationToken.deleteMany({
        where: { userId, usedAt: null },
      });
      await tx.emailVerificationToken.create({
        data: { userId, tokenHash: hash, expiresAt },
      });
    },
    { isolationLevel: "Serializable" },
  );

  const url = `${appUrl}/verify-email?token=${encodeURIComponent(raw)}`;
  const result = await sendVerificationEmail(user.email, url);
  return { ok: result.ok, error: result.error };
}

/**
 * Verify an email using a raw token from a link. Returns true only when the
 * token is valid, unused, and unexpired. Marks the token used and sets
 * emailVerifiedAt on the user. Single-use is enforced atomically.
 */
export async function verifyEmailToken(rawToken: string): Promise<boolean> {
  const db = getDb();
  if (!db) return false;

  await cleanupExpiredVerificationTokens(db);

  const hash = hashToken(rawToken);

  return db.$transaction(async (tx) => {
    const now = new Date();
    const record = await tx.emailVerificationToken.findUnique({
      where: { tokenHash: hash },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });
    if (!record) return false;
    if (record.usedAt) return false;
    if (record.expiresAt.getTime() <= now.getTime()) {
      await tx.emailVerificationToken.deleteMany({
        where: { id: record.id, expiresAt: { lt: now } },
      });
      return false;
    }

    const updated = await tx.emailVerificationToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (updated.count === 0) return false;

    await tx.user.update({
      where: { id: record.userId },
      data: { emailVerifiedAt: now },
    });
    return true;
  });
}