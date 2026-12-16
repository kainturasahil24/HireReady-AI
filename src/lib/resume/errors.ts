/**
 * Error raised when an uploaded file cannot be accepted as a readable PDF.
 * The API maps this class to a safe JSON error response.
 */

export type PdfErrorCode =
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE_TYPE"
  | "PDF_EMPTY"
  | "INVALID_PDF"
  | "PDF_PASSWORD_PROTECTED"
  | "PDF_CORRUPTED"
  | "PDF_NO_TEXT"
  | "PDF_TOO_MANY_PAGES";

export class PdfError extends Error {
  readonly code: PdfErrorCode;
  readonly status: number;

  constructor(code: PdfErrorCode, status: number, message: string) {
    super(message);
    this.name = "PdfError";
    this.code = code;
    this.status = status;
  }
}
