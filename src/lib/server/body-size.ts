/**
 * Request body size limits and a bounded reader.
 *
 * The reader checks Content-Length when present, then also counts bytes while
 * reading the stream. Chunked requests without Content-Length are therefore
 * still bounded, and no more than maxBytes is ever buffered.
 */

export const BODY_LIMITS = {
  /** Login, signup: name, email and password only. */
  auth: 16 * 1024,
  /** Settings, improve-accept, interview answer/finish. */
  standard: 64 * 1024,
  /** AI requests with resume text and job descriptions (schema max ~35k chars). */
  large: 256 * 1024,
} as const;

export type ReadLimitedBodyResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "too_large" | "read_error" };

export async function readLimitedBody(
  request: Request,
  maxBytes: number,
): Promise<ReadLimitedBodyResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "read_error" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}
