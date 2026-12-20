import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_PDF_BYTES,
  MAX_PDF_LABEL,
  MAX_PDF_PAGES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  MAX_UPLOAD_PAGES,
  MIN_EXTRACTED_TEXT_CHARS,
  MIN_PDF_TEXT_CHARS,
} from "../src/lib/resume/constants";
import { cleanFileName, titleFromFileName } from "../src/lib/resume/pdf";

test("shared upload constants keep the existing PDF limits", () => {
  assert.equal(MAX_UPLOAD_BYTES, 4 * 1024 * 1024);
  assert.equal(MAX_UPLOAD_LABEL, "4 MB");
  assert.equal(MAX_UPLOAD_PAGES, 20);
  assert.equal(MIN_EXTRACTED_TEXT_CHARS, 150);

  assert.equal(MAX_PDF_BYTES, MAX_UPLOAD_BYTES);
  assert.equal(MAX_PDF_LABEL, MAX_UPLOAD_LABEL);
  assert.equal(MAX_PDF_PAGES, MAX_UPLOAD_PAGES);
  assert.equal(MIN_PDF_TEXT_CHARS, MIN_EXTRACTED_TEXT_CHARS);
});

test("upload body limit leaves room for multipart overhead below Vercel Hobby's 4.5 MB limit", () => {
  const multipartOverheadBytes = 64 * 1024;
  const vercelHobbyBodyLimitBytes = 4.5 * 1024 * 1024;
  assert.ok(MAX_UPLOAD_BYTES + multipartOverheadBytes < vercelHobbyBodyLimitBytes);
});

test("cleanFileName removes paths and control characters and keeps a fallback", () => {
  assert.equal(cleanFileName("C:\\Users\\me\\resume.pdf"), "resume.pdf");
  assert.equal(cleanFileName("folder/sub/My Resume.docx"), "My Resume.docx");
  assert.equal(cleanFileName("bad\u0000name\u001f.pdf"), "badname.pdf");
  assert.equal(cleanFileName("   "), "resume.pdf");
  assert.equal(cleanFileName("   ", "resume.docx"), "resume.docx");
  assert.equal(cleanFileName(""), "resume.pdf");
  assert.equal(cleanFileName("a".repeat(250)).length, 200);
});

test("titleFromFileName builds a readable title for PDF and other document names", () => {
  assert.equal(titleFromFileName("Jane_Doe_Resume.pdf"), "Jane Doe Resume");
  assert.equal(titleFromFileName("Jane_Doe_Resume.PDF"), "Jane Doe Resume");
  assert.equal(titleFromFileName("jane-resume-final.docx"), "jane resume final");
  assert.equal(titleFromFileName("resume"), "resume");
  assert.equal(titleFromFileName("___"), "Uploaded resume");
  assert.equal(titleFromFileName("a".repeat(150) + ".pdf").length, 120);
});
