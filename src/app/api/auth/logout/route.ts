import { endSession } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import { checkCsrf } from "@/lib/server/csrf";

/** POST /api/auth/logout – revoke the current session and clear the cookie. */
export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    await endSession();
    return jsonOk({ signedOut: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
