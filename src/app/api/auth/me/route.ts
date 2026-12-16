import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";

/** GET /api/auth/me – the signed-in user. Never returns the password hash. */
export async function GET() {
  await connection();
  try {
    const user = await requireUser();
    return jsonOk({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
