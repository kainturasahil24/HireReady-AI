import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";

import {
  DOCX_MIME_TYPE,
  MAX_ANALYSIS_TEXT_CHARS,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_DOCX_ZIP_ENTRIES,
  MAX_UPLOAD_BYTES,
} from "../src/lib/resume/constants";
import {
  assertDocxFile,
  assertDocxSignature,
  extractDocxText,
} from "../src/lib/resume/docx";
import { DocxError } from "../src/lib/resume/errors";

const RESUME_PARAGRAPHS = [
  "Jane Doe - Software Engineer",
  "Built web applications with JavaScript, TypeScript, React, Node and PostgreSQL.",
  "Led a team project and improved page speed by forty percent.",
  "Wrote clear tests and documentation for every release.",
  "Built three portfolio projects with REST APIs and responsive user interfaces.",
];

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildDocumentXml(paragraphs: string[]): string {
  const body = paragraphs
    .map(
      (paragraph) =>
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(paragraph)}</w:t></w:r></w:p>`,
    )
    .join("");
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}</w:body></w:document>`
  );
}

type DocxFixtureOptions = {
  paragraphs?: string[];
  omitDocument?: boolean;
  extraEntries?: number;
  fillerBytes?: number;
  compression?: "DEFLATE" | "STORE";
};

async function buildDocx(options: DocxFixtureOptions = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>",
  );
  if (!options.omitDocument) {
    zip.file(
      "word/document.xml",
      buildDocumentXml(options.paragraphs ?? RESUME_PARAGRAPHS),
    );
  }
  const extraEntries = options.extraEntries ?? 0;
  for (let index = 0; index < extraEntries; index += 1) {
    zip.file(`extra/entry-${index}.txt`, "x");
  }
  if (options.fillerBytes) {
    zip.file("extra/large.bin", "a".repeat(options.fillerBytes));
  }
  return zip.generateAsync({
    type: "uint8array",
    compression: options.compression ?? "DEFLATE",
  });
}

function findBytes(haystack: Uint8Array, needle: string): number {
  const target = new TextEncoder().encode(needle);
  for (let index = 0; index + target.length <= haystack.length; index += 1) {
    if (target.every((value, offset) => haystack[index + offset] === value)) {
      return index;
    }
  }
  return -1;
}

function findLocalEntryDataStart(bytes: Uint8Array, entryName: string): number {
  const copy = bytes;
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const target = new TextEncoder().encode(entryName);
  for (let index = 0; index + 30 <= copy.length; index += 1) {
    const isLocal =
      copy[index] === 0x50 &&
      copy[index + 1] === 0x4b &&
      copy[index + 2] === 0x03 &&
      copy[index + 3] === 0x04;
    if (!isLocal) continue;
    const nameLength = view.getUint16(index + 26, true);
    const extraLength = view.getUint16(index + 28, true);
    if (nameLength !== target.length) continue;
    const matches = target.every(
      (value, offset) => copy[index + 30 + offset] === value,
    );
    if (!matches) continue;
    return index + 30 + nameLength + extraLength;
  }
  throw new Error("Local file entry not found.");
}

function patchZipEncryptionFlag(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  for (let index = 0; index + 4 <= copy.length; index += 1) {
    const isLocal =
      copy[index] === 0x50 &&
      copy[index + 1] === 0x4b &&
      copy[index + 2] === 0x03 &&
      copy[index + 3] === 0x04;
    const isCentral =
      copy[index] === 0x50 &&
      copy[index + 1] === 0x4b &&
      copy[index + 2] === 0x01 &&
      copy[index + 3] === 0x02;
    if (isLocal && index + 8 <= copy.length) {
      view.setUint16(index + 6, view.getUint16(index + 6, true) | 1, true);
    }
    if (isCentral && index + 10 <= copy.length) {
      view.setUint16(index + 8, view.getUint16(index + 8, true) | 1, true);
    }
  }
  return copy;
}

function patchCentralUncompressedSize(
  bytes: Uint8Array,
  entryName: string,
  size: number,
): Uint8Array {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const target = new TextEncoder().encode(entryName);
  for (let index = 0; index + 46 <= copy.length; index += 1) {
    const isCentral =
      copy[index] === 0x50 &&
      copy[index + 1] === 0x4b &&
      copy[index + 2] === 0x01 &&
      copy[index + 3] === 0x02;
    if (!isCentral) continue;
    const nameLength = view.getUint16(index + 28, true);
    if (nameLength !== target.length) continue;
    const matches = target.every(
      (value, offset) => copy[index + 46 + offset] === value,
    );
    if (!matches) continue;
    view.setUint32(index + 24, size, true);
    return copy;
  }
  throw new Error("Central directory entry not found.");
}

function assertDocxErrorSync(
  work: () => void,
  code: string,
  status: number,
): void {
  let caught: unknown;
  try {
    work();
  } catch (error) {
    caught = error;
  }
  if (!(caught instanceof DocxError)) {
    assert.fail(`Expected DocxError ${code}.`);
  }
  assert.equal(caught.code, code);
  assert.equal(caught.status, status);
  assert.ok(caught.message.length > 0);
}

async function assertDocxRejects(
  work: () => Promise<unknown>,
  code: string,
  status: number,
): Promise<void> {
  let caught: unknown;
  try {
    await work();
  } catch (error) {
    caught = error;
  }
  if (!(caught instanceof DocxError)) {
    assert.fail(`Expected DocxError ${code}.`);
  }
  assert.equal(caught.code, code);
  assert.equal(caught.status, status);
  assert.ok(caught.message.length > 0);
}

test("valid DOCX upload metadata and text extraction", async () => {
  const bytes = await buildDocx();
  assert.doesNotThrow(() =>
    assertDocxFile({
      type: DOCX_MIME_TYPE,
      size: bytes.byteLength,
      name: "Jane_Doe_Resume.docx",
    }),
  );
  assert.doesNotThrow(() => assertDocxSignature(bytes));

  const result = await extractDocxText(bytes);
  assert.equal(result.pageCount, 0);
  assert.ok(result.text.includes("Jane Doe - Software Engineer"));
  assert.ok(result.text.includes("JavaScript, TypeScript, React, Node"));
  assert.equal(result.text.includes("\u0000"), false);
  assert.equal(result.text.startsWith(" "), false);
  assert.equal(result.text.endsWith(" "), false);
});

test("normalization collapses extra whitespace safely", async () => {
  const paragraphs = [
    ...RESUME_PARAGRAPHS,
    "Line with   many\tspaces and\r\nnew lines.",
  ];
  const bytes = await buildDocx({ paragraphs });
  const result = await extractDocxText(bytes);
  assert.ok(result.text.includes("Line with many spaces and"));
  assert.equal(result.text.includes("\t"), false);
  assert.equal(result.text.includes("\r"), false);
  assert.equal(result.text.includes("\n\n\n"), false);
});

test("wrong MIME type is rejected before reading bytes", () => {
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: "application/pdf",
        size: 100,
        name: "resume.docx",
      }),
    "UNSUPPORTED_FILE_TYPE",
    415,
  );
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: "application/octet-stream",
        size: 100,
        name: "resume.docx",
      }),
    "UNSUPPORTED_FILE_TYPE",
    415,
  );
});

test("wrong file extension is rejected", () => {
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: DOCX_MIME_TYPE,
        size: 100,
        name: "resume.pdf",
      }),
    "UNSUPPORTED_FILE_TYPE",
    415,
  );
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: DOCX_MIME_TYPE,
        size: 100,
        name: "resume.doc",
      }),
    "UNSUPPORTED_FILE_TYPE",
    415,
  );
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: DOCX_MIME_TYPE,
        size: 100,
        name: "resume",
      }),
    "UNSUPPORTED_FILE_TYPE",
    415,
  );
});

test("empty file and oversized file are rejected", async () => {
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: DOCX_MIME_TYPE,
        size: 0,
        name: "empty.docx",
      }),
    "DOCX_EMPTY",
    422,
  );

  const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
  oversized.set([0x50, 0x4b, 0x03, 0x04], 0);
  assertDocxErrorSync(
    () =>
      assertDocxFile({
        type: DOCX_MIME_TYPE,
        size: oversized.byteLength,
        name: "big.docx",
      }),
    "FILE_TOO_LARGE",
    413,
  );
  await assertDocxRejects(
    () => extractDocxText(oversized),
    "FILE_TOO_LARGE",
    413,
  );
});

test("invalid ZIP signature and encrypted Office file are rejected", async () => {
  const plainText = new TextEncoder().encode(
    "This is plain text, not a DOCX archive.",
  );
  assertDocxErrorSync(
    () => assertDocxSignature(plainText),
    "INVALID_DOCX",
    422,
  );
  await assertDocxRejects(
    () => extractDocxText(plainText),
    "INVALID_DOCX",
    422,
  );

  const encryptedOle = new Uint8Array(512);
  encryptedOle.set(OLE_SIGNATURE, 0);
  assertDocxErrorSync(
    () => assertDocxSignature(encryptedOle),
    "DOCX_ENCRYPTED",
    422,
  );
  await assertDocxRejects(
    () => extractDocxText(encryptedOle),
    "DOCX_ENCRYPTED",
    422,
  );
});

test("encrypted ZIP archive is rejected", async () => {
  const bytes = await buildDocx({ compression: "STORE" });
  const encrypted = patchZipEncryptionFlag(bytes);
  await assertDocxRejects(
    () => extractDocxText(encrypted),
    "DOCX_ENCRYPTED",
    422,
  );
});

test("corrupt ZIP archive is rejected safely", async () => {
  const corrupt = new Uint8Array([
    0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("broken archive data"),
  ]);
  await assertDocxRejects(
    () => extractDocxText(corrupt),
    "DOCX_CORRUPTED",
    422,
  );
});

test("DOCX without word/document.xml is rejected", async () => {
  const bytes = await buildDocx({ omitDocument: true, extraEntries: 1 });
  await assertDocxRejects(
    () => extractDocxText(bytes),
    "DOCX_MISSING_DOCUMENT",
    422,
  );
});

test("manipulated ZIP size metadata is rejected", async () => {
  const bytes = await buildDocx({
    compression: "STORE",
    paragraphs: RESUME_PARAGRAPHS,
  });

  const inflatedMetadata = patchCentralUncompressedSize(
    bytes,
    "word/document.xml",
    MAX_DOCX_UNCOMPRESSED_BYTES + 1,
  );
  await assertDocxRejects(
    () => extractDocxText(inflatedMetadata),
    "DOCX_CORRUPTED",
    422,
  );

  const shrunkenMetadata = patchCentralUncompressedSize(
    bytes,
    "word/document.xml",
    10,
  );
  await assertDocxRejects(
    () => extractDocxText(shrunkenMetadata),
    "DOCX_CORRUPTED",
    422,
  );
});

test("actual decompressed data above 50 MB is aborted with a limit error", async () => {
  const bytes = await buildDocx({
    fillerBytes: MAX_DOCX_UNCOMPRESSED_BYTES + 4096,
    compression: "DEFLATE",
  });
  assert.ok(bytes.byteLength < MAX_UPLOAD_BYTES);
  await assertDocxRejects(
    () => extractDocxText(bytes),
    "DOCX_TOO_LARGE_UNCOMPRESSED",
    413,
  );
});

test("corrupt compressed data is rejected safely", async () => {
  const bytes = await buildDocx({ compression: "DEFLATE" });
  const dataStart = findLocalEntryDataStart(bytes, "word/document.xml");
  bytes[dataStart + 2] ^= 0xff;
  bytes[dataStart + 3] ^= 0xff;
  await assertDocxRejects(
    () => extractDocxText(bytes),
    "DOCX_CORRUPTED",
    422,
  );
});

test("CRC mismatch is rejected", async () => {
  const bytes = await buildDocx({ compression: "STORE" });
  const marker = findBytes(bytes, "Jane Doe");
  assert.ok(marker >= 0);
  bytes[marker] ^= 0x01;
  await assertDocxRejects(
    () => extractDocxText(bytes),
    "DOCX_CORRUPTED",
    422,
  );
});

test("excessive ZIP entry count is rejected", async () => {
  const bytes = await buildDocx({
    extraEntries: MAX_DOCX_ZIP_ENTRIES,
    compression: "STORE",
  });
  await assertDocxRejects(
    () => extractDocxText(bytes),
    "DOCX_TOO_MANY_ENTRIES",
    422,
  );
});

test("empty and short extracted text is rejected", async () => {
  const empty = await buildDocx({ paragraphs: [] });
  await assertDocxRejects(() => extractDocxText(empty), "DOCX_NO_TEXT", 422);

  const short = await buildDocx({ paragraphs: ["Too short."] });
  await assertDocxRejects(() => extractDocxText(short), "DOCX_NO_TEXT", 422);
});

test("long DOCX text is extracted completely for downstream analysis limits", async () => {
  const longParagraph = "resume ".repeat(
    Math.ceil((MAX_ANALYSIS_TEXT_CHARS + 500) / 7),
  );
  const bytes = await buildDocx({
    paragraphs: [longParagraph, "End marker"],
    compression: "DEFLATE",
  });
  const result = await extractDocxText(bytes);
  assert.ok(result.text.length > MAX_ANALYSIS_TEXT_CHARS);
  assert.ok(result.text.endsWith("End marker"));
});
