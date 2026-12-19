import { extractText, getDocumentProxy } from "unpdf";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, MAX_UPLOAD_PAGES, MIN_EXTRACTED_TEXT_CHARS, PDF_MIME_TYPE } from "@/lib/resume/constants";
import { PdfError } from "@/lib/resume/errors";
import type { ExtractedResume } from "@/lib/resume/types";

/**
 * Server-side PDF validation and text extraction.
 * Uses unpdf (PDF.js) to read the text layer of a PDF.
 * The original PDF bytes are never saved to the database.
 */

type PdfFileInfo = {
  type: string;
  size: number;
};

/** Check the declared MIME type and file size before reading the bytes. */
export function assertPdfFile(file: PdfFileInfo): void {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new PdfError(
      "FILE_TOO_LARGE",
      413,
      `The PDF is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`,
    );
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new PdfError("PDF_EMPTY", 422, "The file is empty. Choose a PDF that contains your resume.");
  }
  const mime = file.type.toLowerCase().split(";")[0].trim();
  if (mime !== PDF_MIME_TYPE) {
    throw new PdfError("UNSUPPORTED_FILE_TYPE", 415, "Only PDF files are accepted. Upload a .pdf file.");
  }
}

/** Check the PDF file signature (the first 5 bytes must be "%PDF-"). */
export function assertPdfSignature(bytes: Uint8Array): void {
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  const matches =
    bytes.byteLength >= signature.length &&
    signature.every((value, index) => bytes[index] === value);
  if (!matches) {
    throw new PdfError(
      "INVALID_PDF",
      422,
      "This file is not a valid PDF. Its content does not match the PDF format.",
    );
  }
}

/** Clean a user file name for display and storage. */
export function cleanFileName(name: string, fallback = "resume.pdf"): string {
  const base = name.split(/[\\/]/).pop() ?? fallback;
  // Remove control characters and keep a safe length.
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 200);
  return cleaned || fallback;
}

/** Build a readable resume title from a document file name. */
export function titleFromFileName(fileName: string): string {
  const title = cleanFileName(fileName)
    .replace(/\.(pdf|docx)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (title || "Uploaded resume").slice(0, 120);
}

/** Normalize extracted text without changing the candidate's words. */
function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mapPdfError(error: unknown): PdfError {
  if (error instanceof PdfError) return error;

  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  const message = error instanceof Error ? error.message : "";

  if (name === "PasswordException" || /password/i.test(message)) {
    return new PdfError(
      "PDF_PASSWORD_PROTECTED",
      422,
      "This PDF is password-protected. Remove the password and upload it again.",
    );
  }
  if (
    name === "InvalidPDFException" ||
    name === "FormatError" ||
    /invalid pdf|missing pdf/i.test(message)
  ) {
    return new PdfError(
      "PDF_CORRUPTED",
      422,
      "This PDF is damaged or could not be read. Export it again and retry.",
    );
  }
  return new PdfError(
    "PDF_CORRUPTED",
    422,
    "This PDF could not be read. It may be damaged or use an unsupported format.",
  );
}

/**
 * Extract the selectable text from a PDF.
 * Throws PdfError for password-protected, corrupted, too-long or scanned PDFs.
 */
export async function extractResumeText(
  bytes: Uint8Array,
): Promise<ExtractedResume> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  } catch (error) {
    throw mapPdfError(error);
  }

  try {
    if (pdf.numPages > MAX_UPLOAD_PAGES) {
      throw new PdfError(
        "PDF_TOO_MANY_PAGES",
        422,
        `This PDF has more than ${MAX_UPLOAD_PAGES} pages. Upload a resume with ${MAX_UPLOAD_PAGES} pages or fewer.`,
      );
    }

    const extracted = await extractText(pdf, { mergePages: true });
    const text = normalizeExtractedText(String(extracted.text ?? ""));

    if (text.length < MIN_EXTRACTED_TEXT_CHARS) {
      throw new PdfError(
        "PDF_NO_TEXT",
        422,
        "No selectable text was found in this PDF. It may be a scanned image. Upload a text-based PDF resume.",
      );
    }

    return { text, pageCount: extracted.totalPages || pdf.numPages };
  } catch (error) {
    throw mapPdfError(error);
  } finally {
    try {
      await pdf.loadingTask.destroy();
    } catch {
      // Cleanup errors are not important for the response.
    }
  }
}
