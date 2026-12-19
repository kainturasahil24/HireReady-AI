import * as yauzl from "yauzl";
import mammoth from "mammoth";
import {
  DOCX_MIME_TYPE,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_DOCX_ZIP_ENTRIES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  MIN_EXTRACTED_TEXT_CHARS,
} from "@/lib/resume/constants";
import { DocxError } from "@/lib/resume/errors";
import type { ExtractedResume } from "@/lib/resume/types";

/**
 * Server-side DOCX validation and text extraction.
 * The archive is streamed in memory with yauzl before Mammoth runs.
 * Decompressed byte counts are measured from real output, not from ZIP metadata.
 * The original DOCX bytes are never written to disk or saved to the database.
 */

type DocxFileInfo = {
  type: string;
  size: number;
  name: string;
};

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
// Office encrypted documents are OLE compound files, not ZIP files.
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const REQUIRED_DOCUMENT_ENTRY = "word/document.xml";

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let value = crc;
  for (let index = 0; index < bytes.byteLength; index += 1) {
    value = CRC32_TABLE[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  }
  return value;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return (
    bytes.byteLength >= signature.length &&
    signature.every((value, index) => bytes[index] === value)
  );
}

function fileTooLarge(): DocxError {
  return new DocxError(
    "FILE_TOO_LARGE",
    413,
    `The DOCX is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`,
  );
}

function unsupportedFileType(): DocxError {
  return new DocxError(
    "UNSUPPORTED_FILE_TYPE",
    415,
    "Only DOCX files are accepted. Upload a .docx file.",
  );
}

function encryptedDocx(): DocxError {
  return new DocxError(
    "DOCX_ENCRYPTED",
    422,
    "This DOCX is password-protected. Remove the password and upload it again.",
  );
}

function damagedDocx(): DocxError {
  return new DocxError(
    "DOCX_CORRUPTED",
    422,
    "This DOCX is damaged or could not be read. Export it again and retry.",
  );
}

function uncompressedTooLarge(): DocxError {
  return new DocxError(
    "DOCX_TOO_LARGE_UNCOMPRESSED",
    413,
    "This DOCX is too large when opened. Export a simpler resume and upload it again.",
  );
}

function tooManyEntries(): DocxError {
  return new DocxError(
    "DOCX_TOO_MANY_ENTRIES",
    422,
    `This DOCX contains too many entries. The maximum is ${MAX_DOCX_ZIP_ENTRIES}.`,
  );
}

function missingDocument(): DocxError {
  return new DocxError(
    "DOCX_MISSING_DOCUMENT",
    422,
    "This DOCX is not a valid Word document. It does not contain the main document file.",
  );
}

/** Check the declared MIME type, extension and file size before reading bytes. */
export function assertDocxFile(file: DocxFileInfo): void {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw fileTooLarge();
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new DocxError(
      "DOCX_EMPTY",
      422,
      "The file is empty. Choose a DOCX that contains your resume.",
    );
  }
  const mime = file.type.toLowerCase().split(";")[0].trim();
  if (mime !== DOCX_MIME_TYPE) {
    throw unsupportedFileType();
  }
  const baseName = file.name.split(/[\\/]/).pop() ?? "";
  if (!baseName.toLowerCase().endsWith(".docx")) {
    throw unsupportedFileType();
  }
}

/**
 * Check the archive signature.
 * Encrypted Office documents use the OLE signature and are refused clearly.
 */
export function assertDocxSignature(bytes: Uint8Array): void {
  if (startsWith(bytes, OLE_SIGNATURE)) {
    throw encryptedDocx();
  }
  if (!startsWith(bytes, ZIP_SIGNATURE)) {
    throw new DocxError(
      "INVALID_DOCX",
      422,
      "This file is not a valid DOCX. Its content does not match the DOCX format.",
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

function mapArchiveError(error: unknown): DocxError {
  if (error instanceof DocxError) return error;
  if (/encrypted/i.test(errorMessage(error))) {
    return encryptedDocx();
  }
  return damagedDocx();
}

async function openDocxZip(bytes: Uint8Array): Promise<yauzl.ZipFile> {
  try {
    return await yauzl.fromBufferPromise(Buffer.from(bytes), {
      lazyEntries: true,
      // scanZipEntry compares the actual streamed byte count and CRC32
      // against the entry metadata for every entry.
      validateEntrySizes: false,
    });
  } catch (error) {
    throw mapArchiveError(error);
  }
}

/**
 * Decompress one entry as a stream, count the actual bytes, and check CRC32.
 * The stream is destroyed as soon as the remaining byte budget is exceeded.
 */
async function scanZipEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  remainingBytes: number,
): Promise<number> {
  if (entry.isEncrypted()) {
    throw encryptedDocx();
  }

  let stream;
  try {
    stream = await zip.openReadStreamPromise(entry);
  } catch (error) {
    throw mapArchiveError(error);
  }

  let actualBytes = 0;
  let crc = 0xffffffff;

  try {
    for await (const chunk of stream) {
      const bytes = chunk as Uint8Array;
      actualBytes += bytes.byteLength;
      if (actualBytes > remainingBytes) {
        stream.destroy();
        throw uncompressedTooLarge();
      }
      crc = updateCrc32(crc, bytes);
    }
  } catch (error) {
    stream.destroy();
    throw mapArchiveError(error);
  }

  if (actualBytes !== entry.uncompressedSize) {
    throw damagedDocx();
  }
  const actualCrc = (crc ^ 0xffffffff) >>> 0;
  if (actualCrc !== (entry.crc32 >>> 0)) {
    throw damagedDocx();
  }
  return actualBytes;
}

/** Stream every entry in memory and enforce real size and integrity limits. */
async function inspectDocxZip(bytes: Uint8Array): Promise<void> {
  const zip = await openDocxZip(bytes);
  let entryCount = 0;
  let totalUncompressed = 0;
  let hasDocument = false;

  try {
    for await (const entry of zip.eachEntry()) {
      entryCount += 1;
      if (entryCount > MAX_DOCX_ZIP_ENTRIES) {
        throw tooManyEntries();
      }

      if (
        entry.fileName === REQUIRED_DOCUMENT_ENTRY &&
        !entry.fileName.endsWith("/")
      ) {
        hasDocument = true;
      }

      const remainingBytes = MAX_DOCX_UNCOMPRESSED_BYTES - totalUncompressed;
      const bytesRead = await scanZipEntry(zip, entry, remainingBytes);
      totalUncompressed += bytesRead;
    }
  } catch (error) {
    throw mapArchiveError(error);
  } finally {
    zip.close();
  }

  if (!hasDocument) {
    throw missingDocument();
  }
}

/** Normalize extracted text without changing the candidate's words. */
function normalizeDocxText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mapDocxExtractionError(error: unknown): DocxError {
  if (error instanceof DocxError) return error;
  if (/encrypted/i.test(errorMessage(error))) {
    return encryptedDocx();
  }
  return damagedDocx();
}

/**
 * Extract the plain text from a validated DOCX file.
 * Returns complete normalized text. The analysis routes apply the 20,000
 * character limit when they build AI input, as they do for PDF resumes.
 * Throws DocxError for encrypted, corrupted, unsafe or unreadable files.
 */
export async function extractDocxText(
  bytes: Uint8Array,
): Promise<ExtractedResume> {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw fileTooLarge();
  }
  if (bytes.byteLength === 0) {
    throw new DocxError(
      "DOCX_EMPTY",
      422,
      "The file is empty. Choose a DOCX that contains your resume.",
    );
  }

  assertDocxSignature(bytes);
  await inspectDocxZip(bytes);

  let raw: string;
  try {
    const extracted = await mammoth.extractRawText({
      buffer: Buffer.from(bytes),
    });
    raw = extracted.value;
  } catch (error) {
    throw mapDocxExtractionError(error);
  }

  const text = normalizeDocxText(String(raw ?? ""));

  if (text.length < MIN_EXTRACTED_TEXT_CHARS) {
    throw new DocxError(
      "DOCX_NO_TEXT",
      422,
      "No readable text was found in this DOCX. Upload a DOCX that contains your resume text.",
    );
  }

  return { text, pageCount: 0 };
}
