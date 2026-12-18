/**
 * Build a small, safe metadata object from an unknown thrown value.
 *
 * Only structural fields that are safe to log are returned. The error message
 * and stack trace are intentionally excluded so request data, database details
 * and user content cannot leak through logs.
 */
export function safeErrorMetadata(error: unknown): {
  name?: string;
  code?: string | number;
  status?: number;
} {
  const metadata: { name?: string; code?: string | number; status?: number } = {};

  if (!error || typeof error !== "object") {
    return metadata;
  }

  const record = error as Record<string, unknown>;

  if (typeof record.name === "string" && record.name.length > 0) {
    metadata.name = record.name.slice(0, 100);
  }

  if (
    typeof record.code === "string" ||
    (typeof record.code === "number" && Number.isFinite(record.code))
  ) {
    if (typeof record.code === "string") {
      metadata.code = record.code.slice(0, 100);
    } else {
      metadata.code = record.code;
    }
  }

  for (const key of ["status", "statusCode"] as const) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      metadata.status = value;
      break;
    }
  }

  return metadata;
}
