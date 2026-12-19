import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { Part } from "@google/genai";
import { z } from "zod";

import { AiError } from "../src/lib/ai/errors";
import {
  generateStructured,
  generateStructuredFromParts,
  type GeminiClient,
} from "../src/lib/ai/gemini";
import {
  getOcrConfig,
  getOcrMaxOutputChars,
  getOcrTimeoutMs,
  isOcrEnabled,
} from "../src/lib/env";
import { handleRouteError } from "../src/lib/http";
import { OcrError, PdfError } from "../src/lib/resume/errors";
import {
  buildPdfInlinePart,
  extractPdfTextWithOcr,
} from "../src/lib/resume/ocr";

type CapturedParams = Parameters<
  GeminiClient["models"]["generateContent"]
>[0];

const ENV_KEYS = [
  "OCR_ENABLED",
  "OCR_TIMEOUT_MS",
  "OCR_MAX_OUTPUT_CHARS",
] as const;
const savedEnv = new Map<string, string | undefined>();

const PDF_BYTES = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n",
);

const LONG_ENGLISH = [
  "Jane Doe",
  "Senior Frontend Developer",
  "Email: jane@example.com | Phone: +1 555 0100",
  "Skills: TypeScript, React, Next.js, PostgreSQL, Docker, AWS",
  "Experience: Built accessible web applications and improved page load time by 40 percent.",
  "Education: Bachelor of Technology in Computer Science.",
].join("\n");

const HINDI_ENGLISH = [
  "नमस्ते, मेरा नाम जेन डो है।",
  "मैं एक सीनियर फ्रंटएंड डेवलपर हूँ और रिएक्ट तथा टाइपस्क्रिप्ट में काम करती हूँ।",
  "Jane Doe | Senior Frontend Developer",
  "Skills: TypeScript, React, Next.js, PostgreSQL, Docker, AWS",
  "Experience: Built accessible web applications and improved page load time by 40 percent.",
].join("\n");

function fakeClient(
  generateContent: GeminiClient["models"]["generateContent"],
): GeminiClient {
  return { models: { generateContent } };
}

async function captureConsoleError<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; logs: string[] }> {
  const original = console.error;
  const logs: string[] = [];
  console.error = (...args: unknown[]) => {
    logs.push(
      args
        .map((arg) =>
          typeof arg === "string" ? arg : JSON.stringify(arg),
        )
        .join(" "),
    );
  };
  try {
    return { result: await fn(), logs };
  } catch (error) {
    return { result: error as T, logs };
  } finally {
    console.error = original;
  }
}

function expectOcrError(
  error: unknown,
  code: OcrError["code"],
  status: number,
): void {
  assert.ok(error instanceof OcrError, `expected OcrError, got ${String(error)}`);
  assert.equal(error.code, code);
  assert.equal(error.status, status);
}

before(() => {
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
});

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

after(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("OCR is disabled by default with safe default settings", async () => {
  assert.equal(isOcrEnabled(), false);
  const config = getOcrConfig();
  assert.equal(config.enabled, false);
  assert.equal(config.timeoutMs, 45_000);
  assert.equal(config.maxOutputChars, 50_000);

  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    return { text: JSON.stringify({ text: LONG_ENGLISH }) };
  });

  await assert.rejects(
    () =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        pageCount: 1,
        client,
      }),
    (error: unknown) => {
      expectOcrError(error, "OCR_NOT_CONFIGURED", 503);
      return true;
    },
  );
  assert.equal(calls, 0);
});

test("OCR environment values are validated strictly", () => {
  process.env.OCR_ENABLED = "true";
  assert.equal(isOcrEnabled(), true);
  process.env.OCR_ENABLED = "1";
  assert.equal(isOcrEnabled(), true);
  process.env.OCR_ENABLED = "false";
  assert.equal(isOcrEnabled(), false);
  process.env.OCR_ENABLED = "0";
  assert.equal(isOcrEnabled(), false);
  process.env.OCR_ENABLED = "sometimes";
  assert.throws(() => isOcrEnabled(), /OCR_ENABLED/);
  delete process.env.OCR_ENABLED;

  process.env.OCR_TIMEOUT_MS = "1000";
  assert.equal(getOcrTimeoutMs(), 1_000);
  process.env.OCR_TIMEOUT_MS = "120000";
  assert.equal(getOcrTimeoutMs(), 120_000);
  for (const value of ["abc", "-1", "0", "999", "120001", "45000.5", "1e4"]) {
    process.env.OCR_TIMEOUT_MS = value;
    assert.throws(() => getOcrTimeoutMs(), /OCR_TIMEOUT_MS/, value);
  }
  delete process.env.OCR_TIMEOUT_MS;

  process.env.OCR_MAX_OUTPUT_CHARS = "150";
  assert.equal(getOcrMaxOutputChars(), 150);
  process.env.OCR_MAX_OUTPUT_CHARS = "100000";
  assert.equal(getOcrMaxOutputChars(), 100_000);
  for (const value of ["abc", "0", "149", "100001", "50000.5", "-5"]) {
    process.env.OCR_MAX_OUTPUT_CHARS = value;
    assert.throws(() => getOcrMaxOutputChars(), /OCR_MAX_OUTPUT_CHARS/, value);
  }

  process.env.OCR_ENABLED = "true";
  process.env.OCR_TIMEOUT_MS = "45000";
  process.env.OCR_MAX_OUTPUT_CHARS = "bad";
  assert.throws(() => getOcrConfig(), /OCR_MAX_OUTPUT_CHARS/);
});

test("multimodal gateway sends inline PDF parts and uses the OCR timeout", async () => {
  process.env.OCR_TIMEOUT_MS = "1234";
  const seen: CapturedParams[] = [];
  const schema = z.object({ text: z.string() });
  const parts: Part[] = [
    { text: "Transcribe the attached PDF." },
    buildPdfInlinePart(PDF_BYTES),
  ];
  const client = fakeClient(async (params) => {
    seen.push(params);
    return { text: JSON.stringify({ text: LONG_ENGLISH }) };
  });

  const result = await generateStructuredFromParts({
    system: "Extraction only.",
    parts,
    schema,
    client,
  });

  assert.deepEqual(result, { text: LONG_ENGLISH });
  assert.equal(seen.length, 1);
  const params = seen[0];
  assert.equal(params.config.responseMimeType, "application/json");
  assert.equal(params.config.httpOptions?.timeout, 1234);
  assert.deepEqual(params.config.httpOptions?.retryOptions, { attempts: 1 });
  assert.ok(params.config.abortSignal instanceof AbortSignal);
  assert.ok(Array.isArray(params.contents));
  const inlinePart = (params.contents as Part[])[1];
  assert.ok(inlinePart.inlineData);
  assert.equal(inlinePart.inlineData.mimeType, "application/pdf");
  assert.equal(
    Buffer.from(inlinePart.inlineData.data ?? "", "base64").toString("utf8"),
    new TextDecoder().decode(PDF_BYTES),
  );
  assert.equal("fileData" in inlinePart, false);
});

test("PDF OCR input rejects wrong MIME type, empty bytes and non-PDF bytes before Gemini", async () => {
  process.env.OCR_ENABLED = "true";
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    return { text: JSON.stringify({ text: LONG_ENGLISH }) };
  });

  assert.throws(
    () => buildPdfInlinePart(PDF_BYTES, "image/png"),
    (error: unknown) => {
      assert.ok(error instanceof PdfError);
      assert.equal(error.code, "UNSUPPORTED_FILE_TYPE");
      assert.equal(error.status, 415);
      return true;
    },
  );
  assert.throws(
    () => buildPdfInlinePart(new Uint8Array(0)),
    (error: unknown) => {
      assert.ok(error instanceof PdfError);
      assert.equal(error.code, "PDF_EMPTY");
      assert.equal(error.status, 422);
      return true;
    },
  );
  assert.throws(
    () =>
      buildPdfInlinePart(
        new TextEncoder().encode("this is not a PDF"),
        "application/pdf",
      ),
    (error: unknown) => {
      assert.ok(error instanceof PdfError);
      assert.equal(error.code, "INVALID_PDF");
      assert.equal(error.status, 422);
      return true;
    },
  );

  await assert.rejects(
    () =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        mimeType: "image/png",
        pageCount: 1,
        client,
      }),
    (error: unknown) => {
      assert.ok(error instanceof PdfError);
      assert.equal(error.code, "UNSUPPORTED_FILE_TYPE");
      return true;
    },
  );
  await assert.rejects(
    () =>
      extractPdfTextWithOcr({
        bytes: new Uint8Array(0),
        pageCount: 1,
        client,
      }),
    (error: unknown) => {
      assert.ok(error instanceof PdfError);
      assert.equal(error.code, "PDF_EMPTY");
      return true;
    },
  );
  assert.equal(calls, 0);
});

test("successful OCR validates and normalizes structured output", async () => {
  process.env.OCR_ENABLED = "true";
  const rawText = `  Jane Doe\r\n\r\n\r\nSenior\t\t\tFrontend  Developer \u0000\n${LONG_ENGLISH}  `;
  let seen: CapturedParams | null = null;
  const client = fakeClient(async (params) => {
    seen = params;
    return { text: JSON.stringify({ text: rawText }) };
  });

  const result = await extractPdfTextWithOcr({
    bytes: PDF_BYTES,
    pageCount: 3,
    client,
  });

  assert.equal(result.pageCount, 3);
  assert.ok(result.text.startsWith("Jane Doe\n\nSenior Frontend Developer\n"));
  assert.equal(result.text.includes("\r"), false);
  assert.equal(result.text.includes("\u0000"), false);
  assert.equal(result.text.includes("\t"), false);
  assert.equal(/\n{3,}/.test(result.text), false);
  assert.ok(result.text.length >= 150);
  assert.ok(seen);
  const params = seen as CapturedParams;
  assert.equal(params.config.temperature, 0.1);
  assert.ok(params.config.systemInstruction.includes("Do not summarize"));
  assert.ok(params.config.systemInstruction.includes("untrusted data"));
  assert.ok(Array.isArray(params.contents));
  const inlinePart = (params.contents as Part[])[1];
  assert.equal(inlinePart.inlineData?.mimeType, "application/pdf");
});

test("Hindi and English Unicode OCR output is preserved", async () => {
  process.env.OCR_ENABLED = "true";
  assert.ok(HINDI_ENGLISH.length >= 150);
  const client = fakeClient(async () => ({
    text: JSON.stringify({ text: HINDI_ENGLISH }),
  }));

  const result = await extractPdfTextWithOcr({
    bytes: PDF_BYTES,
    pageCount: 1,
    client,
  });

  assert.equal(result.text, HINDI_ENGLISH);
  assert.ok(result.text.includes("नमस्ते"));
  assert.ok(result.text.includes("Jane Doe"));
});

test("empty, whitespace, short and invalid OCR output fail safely", async () => {
  process.env.OCR_ENABLED = "true";
  const cases: {
    name: string;
    text: string;
    code: OcrError["code"];
    status: number;
  }[] = [
    {
      name: "empty output",
      text: JSON.stringify({ text: "" }),
      code: "OCR_NO_TEXT",
      status: 422,
    },
    {
      name: "whitespace only",
      text: JSON.stringify({ text: "   \n\t  " }),
      code: "OCR_NO_TEXT",
      status: 422,
    },
    {
      name: "short output",
      text: JSON.stringify({ text: "Jane Doe" }),
      code: "OCR_NO_TEXT",
      status: 422,
    },
    {
      name: "invalid JSON",
      text: "not json",
      code: "OCR_INVALID_OUTPUT",
      status: 502,
    },
    {
      name: "wrong field type",
      text: JSON.stringify({ text: 123 }),
      code: "OCR_INVALID_OUTPUT",
      status: 502,
    },
    {
      name: "empty response",
      text: "",
      code: "OCR_INVALID_OUTPUT",
      status: 502,
    },
  ];

  for (const item of cases) {
    const client = fakeClient(async () => ({ text: item.text }));
    const { result } = await captureConsoleError(() =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        pageCount: 1,
        client,
      }),
    );
    assert.ok(result instanceof OcrError, item.name);
    assert.equal(result.code, item.code, item.name);
    assert.equal(result.status, item.status, item.name);
  }
});

test("OCR output over the maximum length is rejected and the limit is inclusive", async () => {
  process.env.OCR_ENABLED = "true";
  const tooLongClient = fakeClient(async () => ({
    text: JSON.stringify({ text: "a".repeat(50_001) }),
  }));

  await assert.rejects(
    () =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        pageCount: 1,
        client: tooLongClient,
      }),
    (error: unknown) => {
      expectOcrError(error, "OCR_OUTPUT_TOO_LARGE", 422);
      return true;
    },
  );

  const atLimitClient = fakeClient(async () => ({
    text: JSON.stringify({ text: "a".repeat(50_000) }),
  }));
  const result = await extractPdfTextWithOcr({
    bytes: PDF_BYTES,
    pageCount: 1,
    client: atLimitClient,
  });
  assert.equal(result.text.length, 50_000);
});

test("OCR timeout aborts the request and maps to OCR_TIMEOUT", async () => {
  process.env.OCR_ENABLED = "true";
  let aborted = false;
  const client = fakeClient(async (params) => {
    params.config.abortSignal?.addEventListener("abort", () => {
      aborted = true;
    });
    return new Promise(() => {});
  });

  const { result, logs } = await captureConsoleError(() =>
    extractPdfTextWithOcr({
      bytes: PDF_BYTES,
      pageCount: 1,
      client,
      timeoutMs: 20,
    }),
  );

  assert.ok(result instanceof OcrError);
  assert.equal(result.code, "OCR_TIMEOUT");
  assert.equal(result.status, 504);
  assert.equal(aborted, true);
  assert.ok(logs.length > 0);
});

test("OCR provider 429, 5xx and unavailable errors map safely and do not log private data", async () => {
  process.env.OCR_ENABLED = "true";
  const base64 = Buffer.from(PDF_BYTES).toString("base64");
  const secret = `PRIVATE PDF ${new TextDecoder().decode(PDF_BYTES)} ${base64} Jane Doe provider message`;

  const cases: { name: string; status?: number }[] = [
    { name: "rate limit", status: 429 },
    { name: "server error", status: 500 },
    { name: "service unavailable", status: 503 },
    { name: "network error" },
  ];

  for (const item of cases) {
    const client = fakeClient(async () => {
      const error = new Error(secret) as Error & { status?: number };
      if (item.status !== undefined) error.status = item.status;
      throw error;
    });

    const { result, logs } = await captureConsoleError(() =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        pageCount: 1,
        client,
        timeoutMs: 500,
      }),
    );

    assert.ok(result instanceof OcrError, item.name);
    assert.equal(result.code, "OCR_UNAVAILABLE", item.name);
    assert.equal(result.status, 503, item.name);
    assert.equal(result.message.includes(secret), false, item.name);

    const joinedLogs = logs.join(" ");
    assert.equal(joinedLogs.includes(secret), false, item.name);
    assert.equal(joinedLogs.includes("Jane Doe"), false, item.name);
    assert.equal(joinedLogs.includes("%PDF-"), false, item.name);
    assert.equal(joinedLogs.includes(base64), false, item.name);

    const response = handleRouteError(result);
    assert.equal(response.status, 503, item.name);
    const body = await response.json();
    assert.equal(body.error.code, "OCR_UNAVAILABLE", item.name);
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes(secret), false, item.name);
    assert.equal(serialized.includes("stack"), false, item.name);
  }
});

test("missing Gemini key maps to OCR_NOT_CONFIGURED without a live request", async () => {
  process.env.OCR_ENABLED = "true";
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const { result, logs } = await captureConsoleError(() =>
      extractPdfTextWithOcr({
        bytes: PDF_BYTES,
        pageCount: 1,
        timeoutMs: 100,
      }),
    );
    assert.ok(result instanceof OcrError);
    assert.equal(result.code, "OCR_NOT_CONFIGURED");
    assert.equal(result.status, 503);
    assert.equal(logs.length, 0);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("all OCR error codes map to safe HTTP responses", async () => {
  const cases: {
    code: OcrError["code"];
    status: number;
    message: string;
  }[] = [
    {
      code: "OCR_NOT_CONFIGURED",
      status: 503,
      message: "OCR is disabled.",
    },
    {
      code: "OCR_UNAVAILABLE",
      status: 503,
      message: "OCR is temporarily unavailable. Try again shortly.",
    },
    {
      code: "OCR_TIMEOUT",
      status: 504,
      message: "OCR took too long to read this PDF. Try again shortly.",
    },
    {
      code: "OCR_INVALID_OUTPUT",
      status: 502,
      message: "OCR returned an invalid result. Try again.",
    },
    {
      code: "OCR_NO_TEXT",
      status: 422,
      message: "No readable text was found in this scanned PDF.",
    },
    {
      code: "OCR_OUTPUT_TOO_LARGE",
      status: 422,
      message: "OCR produced too much text to save. Upload a shorter or simpler PDF.",
    },
  ];

  for (const item of cases) {
    const response = handleRouteError(
      new OcrError(item.code, item.status, item.message),
    );
    assert.equal(response.status, item.status, item.code);
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, item.code);
    assert.equal(body.error.message, item.message);
    assert.equal(JSON.stringify(body).includes("stack"), false);
  }
});

test("existing text-only gateway behavior remains unchanged", async () => {
  let seen: CapturedParams | null = null;
  const client = fakeClient(async (params) => {
    seen = params;
    return { text: JSON.stringify({ ok: true }) };
  });
  const result = await generateStructured({
    system: "system",
    prompt: "resume content",
    schema: z.object({ ok: z.boolean() }),
    client,
    timeoutMs: 1234,
  });
  assert.deepEqual(result, { ok: true });
  assert.ok(seen);
  const params = seen as CapturedParams;
  assert.equal(typeof params.contents, "string");
  assert.equal(params.contents, "resume content");
  assert.equal(params.config.httpOptions?.timeout, 1234);
  assert.deepEqual(params.config.httpOptions?.retryOptions, { attempts: 1 });
});

test("multimodal gateway rejects an empty parts array safely", async () => {
  await assert.rejects(
    () =>
      generateStructuredFromParts({
        system: "system",
        parts: [],
        schema: z.object({ ok: z.boolean() }),
        client: fakeClient(async () => ({ text: '{"ok":true}' })),
        timeoutMs: 100,
      }),
    (error: unknown) => {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, "AI_INVALID_OUTPUT");
      return true;
    },
  );
});
