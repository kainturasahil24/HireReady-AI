import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getSettings, saveSettings } from "@/lib/server/settings";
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
  try {
    const user = await requireUser();

    const body = await readJsonBody(request);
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
