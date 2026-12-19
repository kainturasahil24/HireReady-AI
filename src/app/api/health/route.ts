import { connection } from "next/server";
import {
  isAiConfigured,
  isDatabaseConfigured,
  isEmailConfigured,
  getGeminiModel,
} from "@/lib/env";
import { jsonOk } from "@/lib/http";
import type { SystemStatus } from "@/lib/api-types";

export async function GET() {
  // Read environment flags at request time, not at build time.
  try {
    await connection();
  } catch {
    // Allow unit tests to call this handler outside a request scope.
  }
  const status: SystemStatus = {
    aiConfigured: isAiConfigured(),
    databaseConfigured: isDatabaseConfigured(),
    emailConfigured: isEmailConfigured(),
    model: getGeminiModel(),
  };
  return jsonOk(status);
}
