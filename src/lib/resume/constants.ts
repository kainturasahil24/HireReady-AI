/** Shared PDF upload limits for the server and the browser. */

export const PDF_MIME_TYPE = "application/pdf";

/** Maximum accepted PDF file size: 5 MB. */
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_LABEL = "5 MB";

/** Maximum accepted page count for a resume PDF. */
export const MAX_PDF_PAGES = 20;

/** Extracted text shorter than this is treated as a scanned or empty PDF. */
export const MIN_PDF_TEXT_CHARS = 150;

/** The AI analysis receives at most this many characters of resume text. */
export const MAX_ANALYSIS_TEXT_CHARS = 20_000;
