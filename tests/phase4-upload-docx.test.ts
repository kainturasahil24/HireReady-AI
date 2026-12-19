import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import {
  DOCX_MIME_TYPE,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_UPLOAD_BYTES,
} from "../src/lib/resume/constants";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import {
  buildTestDocx,
  docxFileOptions,
  type TestUser,
} from "./phase4-helpers";
import { installAuthMock, setMockUser } from "./phase4-mocks";

const email = `phase4-upload-docx-${randomUUID()}@example.com`;
let user: TestUser;
let uploadPOST: typeof import("../src/app/api/resume/upload/route").POST;

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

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

function uploadRequest(
  form: FormData,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost/api/resume/upload", {
    method: "POST",
    headers,
    body: form,
  });
}

async function expectDocxError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  assert.equal(response.status, status);
  const body = (await response.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(body.error.code, code);
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes("stack"), false);
  assert.equal(/ at .*\.ts/i.test(serialized), false);
  assert.equal(/yauzl|mammoth|jszip/i.test(serialized), false);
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
      name: "Upload DOCX Test",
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

test("valid DOCX upload saves metadata and extracted text, not archive bytes", async () => {
  const docx = await buildTestDocx();
  const file = docxFileOptions(docx, "Jane_Doe_Resume.docx");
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
  assert.equal(body.data.fileName, "Jane_Doe_Resume.docx");
  assert.equal(body.data.fileSize, docx.byteLength);
  assert.equal(body.data.pageCount, 0);
  assert.ok(body.data.extractedChars >= 150);
  const responseText = JSON.stringify(body);
  assert.equal(responseText.includes("word/document.xml"), false);
  assert.equal(responseText.includes("PK"), false);

  const db = getDb();
  assert.ok(db);
  const stored = await db.resume.findUnique({
    where: { id: body.data.resumeId },
    select: {
      userId: true,
      title: true,
      content: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      pageCount: true,
    },
  });
  assert.ok(stored);
  assert.equal(stored.userId, user.id);
  assert.equal(stored.title, "Jane Doe Resume");
  assert.equal(stored.fileName, "Jane_Doe_Resume.docx");
  assert.equal(stored.mimeType, DOCX_MIME_TYPE);
  assert.equal(stored.fileSize, docx.byteLength);
  assert.equal(stored.pageCount, 0);
  assert.equal(stored.content.includes("Jane Doe - Software Engineer"), true);
  assert.equal(stored.content.includes("JavaScript, TypeScript, React"), true);
  assert.equal(stored.content.includes("<w:"), false);
  assert.equal(stored.content.includes("word/document.xml"), false);
  assert.equal(stored.content.includes("PK"), false);
});

test("DOCX upload rejects wrong MIME type and wrong extension", async () => {
  const before = await resumeCount();
  const docx = await buildTestDocx();

  await expectDocxError(
    await uploadPOST(
      uploadRequest(
        uploadForm(docxFileOptions(docx, "resume.docx", "application/pdf")),
      ),
    ),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );
  await expectDocxError(
    await uploadPOST(
      uploadRequest(
        uploadForm(
          docxFileOptions(docx, "resume.docx", "application/octet-stream"),
        ),
      ),
    ),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(docx, "resume.pdf"))),
    ),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(docx, "resume.doc"))),
    ),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  assert.equal(await resumeCount(), before);
});

test("legacy DOC, PNG and JPEG uploads are rejected", async () => {
  const before = await resumeCount();
  const docx = await buildTestDocx();

  const legacyDoc = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], "resume.doc", {
    type: "application/msword",
  });
  await expectDocxError(
    await uploadPOST(uploadRequest(uploadForm(legacyDoc))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  const png = docxFileOptions(docx, "resume.png", "image/png");
  await expectDocxError(
    await uploadPOST(uploadRequest(uploadForm(png))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  const jpeg = docxFileOptions(docx, "resume.jpeg", "image/jpeg");
  await expectDocxError(
    await uploadPOST(uploadRequest(uploadForm(jpeg))),
    415,
    "UNSUPPORTED_FILE_TYPE",
  );

  assert.equal(await resumeCount(), before);
});

test("invalid ZIP and corrupt DOCX archives are rejected safely", async () => {
  const before = await resumeCount();

  const plain = new Uint8Array(
    new TextEncoder().encode("This is plain text, not a DOCX archive."),
  );
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(plain, "fake.docx"))),
    ),
    422,
    "INVALID_DOCX",
  );

  const corrupt = new Uint8Array([
    0x50,
    0x4b,
    0x03,
    0x04,
    ...new TextEncoder().encode("broken archive data"),
  ]);
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(corrupt, "corrupt.docx"))),
    ),
    422,
    "DOCX_CORRUPTED",
  );

  assert.equal(await resumeCount(), before);
});

test("DOCX without word/document.xml is rejected", async () => {
  const before = await resumeCount();
  const docx = await buildTestDocx({ omitDocument: true });
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(docx, "missing.docx"))),
    ),
    422,
    "DOCX_MISSING_DOCUMENT",
  );
  assert.equal(await resumeCount(), before);
});

test("encrypted DOCX upload is rejected safely", async () => {
  const before = await resumeCount();
  const encrypted = new Uint8Array(512);
  encrypted.set(OLE_SIGNATURE, 0);
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(encrypted, "locked.docx"))),
    ),
    422,
    "DOCX_ENCRYPTED",
  );
  assert.equal(await resumeCount(), before);
});

test("oversized compressed DOCX returns 413 and is not saved", async () => {
  const before = await resumeCount();
  const bytes = new Uint8Array(MAX_UPLOAD_BYTES + 1);
  bytes.set([0x50, 0x4b, 0x03, 0x04], 0);
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(bytes, "oversized.docx"))),
    ),
    413,
    "FILE_TOO_LARGE",
  );
  assert.equal(await resumeCount(), before);
});

test("oversized decompressed DOCX content returns 413 and is not saved", async () => {
  const before = await resumeCount();
  const docx = await buildTestDocx({
    fillerBytes: MAX_DOCX_UNCOMPRESSED_BYTES + 4096,
    compression: "DEFLATE",
  });
  assert.ok(docx.byteLength < MAX_UPLOAD_BYTES);

  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(docx, "bomb.docx"))),
    ),
    413,
    "DOCX_TOO_LARGE_UNCOMPRESSED",
  );
  assert.equal(await resumeCount(), before);
});

test("DOCX with empty extracted text is rejected safely", async () => {
  const before = await resumeCount();
  const docx = await buildTestDocx({ paragraphs: [] });
  await expectDocxError(
    await uploadPOST(
      uploadRequest(uploadForm(docxFileOptions(docx, "empty.docx"))),
    ),
    422,
    "DOCX_NO_TEXT",
  );
  assert.equal(await resumeCount(), before);
});

test("unauthenticated DOCX upload returns 401 and saves nothing", async () => {
  const before = await resumeCount();
  setMockUser(null);
  const docx = await buildTestDocx();
  const response = await uploadPOST(
    uploadRequest(uploadForm(docxFileOptions(docx, "unauth.docx"))),
  );
  await expectDocxError(response, 401, "UNAUTHENTICATED");
  assert.equal(await resumeCount(), before);
});

test("upload rate limit applies to DOCX uploads", async () => {
  process.env.RATE_LIMIT_UPLOAD_USER_MAX = "1";
  process.env.RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS = "60";
  const docx = await buildTestDocx();

  const first = await uploadPOST(
    uploadRequest(uploadForm(docxFileOptions(docx, "first.docx"))),
  );
  assert.equal(first.status, 201);

  const before = await resumeCount();
  const second = await uploadPOST(
    uploadRequest(uploadForm(docxFileOptions(docx, "second.docx"))),
  );
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get("Retry-After")) > 0);
  const body = (await second.json()) as { error: { code: string } };
  assert.equal(body.error.code, "RATE_LIMITED");
  assert.equal(await resumeCount(), before);
});
