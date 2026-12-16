import { connection } from "next/server";
import { isAiConfigured, isDatabaseConfigured, getGeminiModel } from "@/lib/env";
import { jsonOk } from "@/lib/http";
import type { SystemStatus } from "@/lib/api-types";

export async function GET() {
  // Read environment flags at request time, not at build time.
  await connection();
  const status: SystemStatus = {
    aiConfigured: isAiConfigured(),
    databaseConfigured: isDatabaseConfigured(),
    model: getGeminiModel(),
  };
  return jsonOk(status);
}
