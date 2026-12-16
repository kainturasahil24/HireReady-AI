import { hashPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { fieldErrorsFrom, signupSchema } from "@/lib/validations/schemas";

/** POST /api/auth/signup – create an account and start a session. */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = signupSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError(
      422,
      "VALIDATION_ERROR",
      "Check the highlighted fields.",
      fieldErrorsFrom(parsed.error),
    );
  }

  const db = getDb();
  if (!db) {
    return jsonError(
      503,
      "DATABASE_NOT_CONFIGURED",
      "The database is not configured. Set DATABASE_URL on the server.",
    );
  }

  const { email, password, name } = parsed.data;

  try {
    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      return jsonError(
        409,
        "ACCOUNT_EXISTS",
        "An account with this email already exists. Sign in instead.",
      );
    }

    const passwordHash = await hashPassword(password);

    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email, name: name ?? null, passwordHash },
        select: { id: true, email: true, name: true, createdAt: true },
      });
      await tx.userSettings.create({
        data: {
          id: created.id,
          fullName: name ?? null,
          email: created.email,
        },
      });
      return created;
    });

    await startSession(user.id);

    return jsonOk(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt.toISOString(),
        },
      },
      201,
    );
  } catch (error) {
    // Unique constraint race: two signups with the same email at once.
    const message = error instanceof Error ? error.message : "";
    if (/P2002|unique constraint/i.test(message)) {
      return jsonError(
        409,
        "ACCOUNT_EXISTS",
        "An account with this email already exists. Sign in instead.",
      );
    }
    return handleRouteError(error);
  }
}
