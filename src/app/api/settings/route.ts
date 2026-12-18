import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getSettings, saveSettings } from "@/lib/server/settings";
import { handleAccountDeletion } from "@/lib/server/account";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import { enforceWriteRateLimit } from "@/lib/server/rate-limit";
import { fieldErrorsFrom, settingsSchema } from "@/lib/validations/schemas";

export async function GET() {
  await connection();
  try {
    const user = await requireUser();
    const settings = await getSettings(user.id);
    return jsonOk({ settings });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const limited = await enforceWriteRateLimit(
      "settings",
      user.id,
      getClientIp(request),
      "write",
    );
    if (limited) return limited;

    const body = await readJsonBody(request, BODY_LIMITS.standard);
    if (!body.ok) return body.response;

    const parsed = settingsSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const settings = await saveSettings(user.id, parsed.data);
    return jsonOk({ settings });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  return handleAccountDeletion(request);
}
