import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DOCX_MIME_TYPE,
  MAX_UPLOAD_BYTES,
  PDF_MIME_TYPE,
} from "../src/lib/resume/constants";
import {
  detectResumeFileFormat,
  docxErrorHint,
  resumePageLabel,
  validateSelectedFile,
} from "../src/lib/resume/upload-ui";

const DOCX_ERROR_CODES = [
  "DOCX_EMPTY",
  "DOCX_NO_TEXT",
  "DOCX_ENCRYPTED",
  "INVALID_DOCX",
  "DOCX_CORRUPTED",
  "DOCX_MISSING_DOCUMENT",
  "DOCX_TOO_MANY_ENTRIES",
  "DOCX_TOO_LARGE_UNCOMPRESSED",
];

function file(overrides: Partial<{ type: string; name: string; size: number }> = {}) {
  return {
    type: PDF_MIME_TYPE,
    name: "resume.pdf",
    size: 1024,
    ...overrides,
  };
}

test("PDF selection still passes client validation", () => {
  const pdf = file();
  assert.equal(detectResumeFileFormat(pdf), "pdf");
  assert.equal(validateSelectedFile(pdf), null);
  assert.equal(
    validateSelectedFile(file({ name: "JANE_RESUME.PDF" })),
    null,
  );
});

test("DOCX selection passes client validation", () => {
  const docx = file({
    type: DOCX_MIME_TYPE,
    name: "Jane_Doe_Resume.docx",
  });
  assert.equal(detectResumeFileFormat(docx), "docx");
  assert.equal(validateSelectedFile(docx), null);
  assert.equal(
    validateSelectedFile(
      file({
        type: `${DOCX_MIME_TYPE}; charset=binary`,
        name: "JANE_RESUME.DOCX",
      }),
    ),
    null,
  );
});

test("wrong file types and mismatched MIME or extension are rejected in the UI", () => {
  const wrongFiles = [
    file({ type: "text/plain", name: "resume.txt" }),
    file({ type: "image/png", name: "resume.png" }),
    file({ type: "image/jpeg", name: "resume.jpeg" }),
    file({ type: "application/msword", name: "resume.doc" }),
    file({ type: DOCX_MIME_TYPE, name: "resume.pdf" }),
    file({ type: DOCX_MIME_TYPE, name: "resume.doc" }),
    file({ type: PDF_MIME_TYPE, name: "resume.docx" }),
    file({ type: PDF_MIME_TYPE, name: "resume" }),
  ];

  for (const candidate of wrongFiles) {
    assert.equal(detectResumeFileFormat(candidate), null);
    assert.match(
      validateSelectedFile(candidate) ?? "",
      /Only PDF and DOCX files are supported/,
    );
  }
});

test("oversized DOCX is rejected and the 4 MB limit stays in place", () => {
  const oversizedDocx = file({
    type: DOCX_MIME_TYPE,
    name: "big.docx",
    size: MAX_UPLOAD_BYTES + 1,
  });
  assert.equal(
    validateSelectedFile(oversizedDocx),
    "The DOCX is too large. The maximum size is 4 MB.",
  );

  const atLimitDocx = file({
    type: DOCX_MIME_TYPE,
    name: "at-limit.docx",
    size: MAX_UPLOAD_BYTES,
  });
  assert.equal(validateSelectedFile(atLimitDocx), null);

  const oversizedPdf = file({ size: MAX_UPLOAD_BYTES + 1 });
  assert.equal(
    validateSelectedFile(oversizedPdf),
    "The PDF is too large. The maximum size is 4 MB.",
  );
});

test("empty PDF and DOCX files show format-specific messages", () => {
  assert.equal(
    validateSelectedFile(file({ size: 0 })),
    "The file is empty. Choose a PDF that contains your resume.",
  );
  assert.equal(
    validateSelectedFile(
      file({ type: DOCX_MIME_TYPE, name: "empty.docx", size: 0 }),
    ),
    "The file is empty. Choose a DOCX that contains your resume.",
  );
});

test("PDF pages keep their label and DOCX pageCount 0 shows no pages", () => {
  assert.equal(resumePageLabel(1), "1 page");
  assert.equal(resumePageLabel(2), "2 pages");
  assert.equal(resumePageLabel(0), null);
  assert.equal(resumePageLabel(null), null);
  assert.equal(resumePageLabel(undefined), null);
  assert.equal(resumePageLabel(-1), null);
  assert.equal(resumePageLabel(Number.NaN), null);
});

test("all DOCX error codes map to safe user-facing hints", () => {
  for (const code of DOCX_ERROR_CODES) {
    const hint = docxErrorHint(code);
    assert.ok(hint, `Missing hint for ${code}`);
    assert.ok(["info", "warning"].includes(hint.variant));
    assert.ok(hint.title.length > 0);
    assert.ok(hint.message.length > 0);
    assert.equal(/yauzl|mammoth|jszip|document\.xml/i.test(hint.message), false);
  }

  assert.equal(docxErrorHint("PDF_NO_TEXT"), null);
  assert.equal(docxErrorHint("UNKNOWN_ERROR"), null);
  assert.equal(docxErrorHint(undefined), null);
});
