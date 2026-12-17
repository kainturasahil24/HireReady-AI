import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import { MAX_PDF_BYTES } from "../src/lib/resume/constants";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import {
  buildTestPdf,
  pdfFileOptions,
  resumeLines,
  SAMPLE_RESUME_TEXT,
  type TestUser,
} from "./phase4-helpers";
import {
  installAuthMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase4-upload-${randomUUID()}@example.com`;
let user: TestUser;
let uploadPOST: typeof import("../src/app/api/resume/upload/route").POST;

const envKeys = [
  "RATE_LIMIT_UPLOAD_USER_MAX",
  "RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS",
  "RATE_LIMIT_UPLOAD_IP_MAX",
  "RATE_LIMIT_UPLOAD_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function uploadForm(file: File | null, name = "file"): FormData {
  const form = new FormData();
  if (file) form.append(name, file);
  return form;
}

function uploadRequest(form: FormData, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/resume/upload", {
    method: "POST",
    headers,
    body: form,
  });
}

function chunkedUploadRequest(file: File): Request {
  const form = uploadForm(file);
  const serialized = new Response(form);
  const contentType = serialized.headers.get("content-type");
  assert.ok(contentType);
  const body = serialized.body;
  assert.ok(body);
  return new Request("http://localhost/api/resume/upload", {
    method: "POST",
    headers: { "content-type": contentType },
    body,
    duplex: "half",
  } as unknown as RequestInit);
}

async function expectPdfError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  assert.equal(response.status, status);
  const body = (await response.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(body.error.code, code);
  assert.equal(JSON.stringify(body).includes("stack"), false);
  assert.equal(/ at .*\.ts/i.test(JSON.stringify(body)), false);
}

async function resumeCount(): Promise<number> {
  const db = getDb();
  assert.ok(db);
  return db.resume.count({ where: { userId: user.id } });
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  installAuthMock();
  uploadPOST = (await import("../src/app/api/resume/upload/route")).POST;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for upload tests");
  const row = await db.user.create({
    data: {
      email,
      name: "Upload Test",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };
});

beforeEach(() => {
  setMockUser(user);
  setRateLimitStore(createInMemoryRateLimitStore());
  process.env.RATE_LIMIT_UPLOAD_USER_MAX = "1000";
  process.env.RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS = "60";
  process.env.RATE_LIMIT_UPLOAD_IP_MAX = "1000";
  process.env.RATE_LIMIT_UPLOAD_IP_WINDOW_SECONDS = "60";
});

after(async () => {
  setRateLimitStore(null);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email } });
  }
});

test("valid PDF upload saves metadata and extracted text, not the PDF bytes", async () => {
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });
  const file = pdfFileOptions(pdf, "Jane_Doe_Resume.pdf");
  const response = await uploadPOST(uploadRequest(uploadForm(file)));
  assert.equal(response.status, 201);
  const body = (await response.json()) as {
    data: {
      resumeId: string;
      title: string;
      fileName: string;
      fileSize: number;
      pageCount: number;
      extractedChars: number;
    };
  };
  assert.equal(body.data.title, "Jane Doe Resume");
  assert.equal(body.data.fileName, "Jane_Doe_Resume.pdf");
  assert.equal(body.data.fileSize, pdf.byteLength);
  assert.equal(body.data.pageCount, 1);
  assert.ok(body.data.extractedChars >= 150);
  assert.equal(JSON.stringify(body).includes("%PDF-"), false);

  const db = getDb();
  assert.ok(db);
  const stored = await db.resume.findUnique({
    where: { id: body.data.resumeId },
    select: {
      userId: true,
      content: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      pageCount: true,
    },
  });
  assert.ok(stored);
  assert.equal(stored.userId, user.id);
  assert.equal(stored.fileName, "Jane_Doe_Resume.pdf");
  assert.equal(stored.mimeType, "application/pdf");
  assert.equal(stored.fileSize, pdf.byteLength);
  assert.equal(stored.pageCount, 1);
  assert.equal(stored.content.includes("Jane Doe"), true);
  assert.equal(stored.content.includes("%PDF-"), false);
  assert.equal(stored.content.includes("endstream"), false);
});

test("invalid file type and wrong MIME type return 415", async () => {
  const before = await resumeCount();
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });

  const textFile = new File([new TextEncoder().encode(SAMPLE_RESUME_TEXT)], "resume.txt", {
    type: "text/plain",
  });
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(textFile))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  const pngMimeWithPdfBytes = pdfFileOptions(pdf, "resume.png", "image/png");
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(pngMimeWithPdfBytes))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  const octetStream = pdfFileOptions(pdf, "resume.pdf", "application/octet-stream");
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(octetStream))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  assert.equal(await resumeCount(), before);
});

test("invalid PDF signature and empty file are rejected", async () => {
  const before = await resumeCount();
  const notPdf = pdfFileOptions(
    new TextEncoder().encode("This is plain text, not a PDF file."),
    "fake.pdf",
  );
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(notPdf))),
    422,
    "INVALID_PDF",
  );

  const empty = pdfFileOptions(new Uint8Array(0), "empty.pdf");
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(empty))),
    422,
    "PDF_EMPTY",
  );

  assert.equal(await resumeCount(), before);
});

test("corrupt, password-protected and excessive-page PDFs are rejected safely", async () => {
  const before = await resumeCount();

  const corruptBytes = new TextEncoder().encode("%PDF-1.4\nthis is corrupted data");
  const corrupt = pdfFileOptions(corruptBytes, "corrupt.pdf");
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(corrupt))),
    422,
    "PDF_CORRUPTED",
  );

  const protectedPdf = buildTestPdf({
    linesPerPage: [resumeLines()],
    passwordProtected: true,
  });
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(pdfFileOptions(protectedPdf, "locked.pdf")))),
    422,
    "PDF_PASSWORD_PROTECTED",
  );

  const longPdf = buildTestPdf({ pageCount: 21 });
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(pdfFileOptions(longPdf, "long.pdf")))),
    422,
    "PDF_TOO_MANY_PAGES",
  );

  assert.equal(await resumeCount(), before);
});

test("oversized PDF returns 413 and is not saved", async () => {
  const before = await resumeCount();
  const bytes = new Uint8Array(MAX_PDF_BYTES + 1);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0);
  const oversized = pdfFileOptions(bytes, "oversized.pdf");
  await expectPdfError(
    await uploadPOST(uploadRequest(uploadForm(oversized))),
    413,
    "FILE_TOO_LARGE",
  );
  assert.equal(await resumeCount(), before);
});

test("malformed multipart and missing file field are rejected", async () => {
  const before = await resumeCount();

  const malformed = new Request("http://localhost/api/resume/upload", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=----broken" },
    body: "this is not valid multipart data",
  });
  await expectPdfError(await uploadPOST(malformed), 400, "INVALID_FORM_DATA");

  const emptyForm = new Request("http://localhost/api/resume/upload", {
    method: "POST",
    body: new FormData(),
  });
  await expectPdfError(await uploadPOST(emptyForm), 422, "FILE_MISSING");

  const formWithString = new FormData();
  formWithString.append("file", "not a file");
  await expectPdfError(
    await uploadPOST(uploadRequest(formWithString)),
    422,
    "FILE_MISSING",
  );

  assert.equal(await resumeCount(), before);
});

test("chunked multipart without Content-Length works and oversized chunks are bounded", async () => {
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });
  const file = pdfFileOptions(pdf, "chunked.pdf");
  const request = chunkedUploadRequest(file);
  assert.equal(request.headers.get("content-length"), null);

  const response = await uploadPOST(request);
  assert.equal(response.status, 201);
  const body = (await response.json()) as {
    data: { resumeId: string; fileName: string };
  };
  assert.equal(body.data.fileName, "chunked.pdf");

  const before = await resumeCount();
  const boundary = "----boundedstream";
  const encoder = new TextEncoder();
  const prefix = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="big.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(prefix);
      const chunk = new Uint8Array(128 * 1024).fill(0x78);
      for (let index = 0; index < 60; index += 1) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  const oversizedChunked = new Request("http://localhost/api/resume/upload", {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    body: stream,
    duplex: "half",
  } as unknown as RequestInit);
  assert.equal(oversizedChunked.headers.get("content-length"), null);

  await expectPdfError(await uploadPOST(oversizedChunked), 413, "FILE_TOO_LARGE");
  assert.equal(await resumeCount(), before);
});

test("unauthenticated upload returns 401 and saves nothing", async () => {
  const before = await resumeCount();
  setMockUser(null);
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });
  const response = await uploadPOST(
    uploadRequest(uploadForm(pdfFileOptions(pdf, "unauth.pdf"))),
  );
  await expectPdfError(response, 401, "UNAUTHENTICATED");
  assert.equal(await resumeCount(), before);
});

test("upload rate limit returns 429 with Retry-After", async () => {
  process.env.RATE_LIMIT_UPLOAD_USER_MAX = "1";
  process.env.RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS = "60";
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });

  const first = await uploadPOST(
    uploadRequest(uploadForm(pdfFileOptions(pdf, "first.pdf"))),
  );
  assert.equal(first.status, 201);

  const before = await resumeCount();
  const second = await uploadPOST(
    uploadRequest(uploadForm(pdfFileOptions(pdf, "second.pdf"))),
  );
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get("Retry-After")) > 0);
  const body = (await second.json()) as { error: { code: string } };
  assert.equal(body.error.code, "RATE_LIMITED");
  assert.equal(await resumeCount(), before);
});
