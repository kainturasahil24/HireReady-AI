/** Shared resume upload limits for the server and the browser. */

export const PDF_MIME_TYPE = "application/pdf";
export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Maximum accepted resume file size: 5 MB. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "5 MB";

/** Maximum accepted page count for a resume document. */
export const MAX_UPLOAD_PAGES = 20;

/** Extracted text shorter than this is treated as empty or unreadable. */
export const MIN_EXTRACTED_TEXT_CHARS = 150;

/** The AI analysis receives at most this many characters of resume text. */
export const MAX_ANALYSIS_TEXT_CHARS = 20_000;

/** Maximum total uncompressed size inside a DOCX archive: 50 MB. */
export const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

/** Maximum number of entries inside a DOCX archive. */
export const MAX_DOCX_ZIP_ENTRIES = 512;

/** PDF-named aliases kept for current callers and tests. */
export const MAX_PDF_BYTES = MAX_UPLOAD_BYTES;
export const MAX_PDF_LABEL = MAX_UPLOAD_LABEL;
export const MAX_PDF_PAGES = MAX_UPLOAD_PAGES;
export const MIN_PDF_TEXT_CHARS = MIN_EXTRACTED_TEXT_CHARS;
