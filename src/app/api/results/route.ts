import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk } from "@/lib/http";
import { listResults } from "@/lib/server/results";
import {
  fieldErrorsFrom,
  resultsQuerySchema,
} from "@/lib/validations/schemas";

export async function GET(request: Request) {
  await connection();
  try {
    const user = await requireUser();

    const url = new URL(request.url);
    const parsed = resultsQuerySchema.safeParse({
      type: url.searchParams.get("type") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
    });

    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the query parameters.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const data = await listResults(user.id, parsed.data);
    return jsonOk(data);
  } catch (error) {
    return handleRouteError(error);
  }
}
