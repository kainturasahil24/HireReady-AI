import { endSession } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";

/** POST /api/auth/logout – clear the session cookie. */
export async function POST() {
  try {
    await endSession();
    return jsonOk({ signedOut: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
