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

/**
 * Error raised when an uploaded file cannot be accepted as a readable DOCX.
 * Keep these codes separate from the PDF codes.
 */
export type DocxErrorCode =
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE_TYPE"
  | "DOCX_EMPTY"
  | "INVALID_DOCX"
  | "DOCX_ENCRYPTED"
  | "DOCX_CORRUPTED"
  | "DOCX_MISSING_DOCUMENT"
  | "DOCX_TOO_MANY_ENTRIES"
  | "DOCX_TOO_LARGE_UNCOMPRESSED"
  | "DOCX_NO_TEXT";

export class DocxError extends Error {
  readonly code: DocxErrorCode;
  readonly status: number;

  constructor(code: DocxErrorCode, status: number, message: string) {
    super(message);
    this.name = "DocxError";
    this.code = code;
    this.status = status;
  }
}
