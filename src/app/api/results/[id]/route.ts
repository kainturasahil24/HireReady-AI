import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk } from "@/lib/http";
import { getResult } from "@/lib/server/results";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  try {
    const user = await requireUser();

    const { id } = await context.params;
    if (!id || id.length > 64) {
      return jsonError(400, "INVALID_ID", "The result id is not valid.");
    }

    const result = await getResult(user.id, id);
    if (!result) {
      return jsonError(404, "NOT_FOUND", "This result does not exist.");
    }
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
