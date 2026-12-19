import {
  DOCX_MIME_TYPE,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  PDF_MIME_TYPE,
} from "@/lib/resume/constants";

export type ResumeFileFormat = "pdf" | "docx";

type ResumeFileInfo = {
  type: string;
  name: string;
  size: number;
};

function normalizedMime(type: string): string {
  return type.toLowerCase().split(";")[0].trim();
}

/** Select a format only when the MIME type and file extension agree. */
export function detectResumeFileFormat(
  file: Pick<ResumeFileInfo, "type" | "name">,
): ResumeFileFormat | null {
  const mime = normalizedMime(file.type);
  const baseName = file.name.split(/[\\/]/).pop() ?? "";
  const lowerName = baseName.toLowerCase();

  if (mime === PDF_MIME_TYPE && lowerName.endsWith(".pdf")) return "pdf";
  if (mime === DOCX_MIME_TYPE && lowerName.endsWith(".docx")) return "docx";
  return null;
}

/** Client-side pre-check. The server repeats every check on the real bytes. */
export function validateSelectedFile(file: ResumeFileInfo): string | null {
  const format = detectResumeFileFormat(file);
  if (!format) {
    return "Only PDF and DOCX files are supported. Choose a .pdf or .docx file.";
  }
  if (file.size === 0) {
    return format === "pdf"
      ? "The file is empty. Choose a PDF that contains your resume."
      : "The file is empty. Choose a DOCX that contains your resume.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return format === "pdf"
      ? `The PDF is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`
      : `The DOCX is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`;
  }
  return null;
}

/** Return a page label only when the format has a known positive page count. */
export function resumePageLabel(
  pageCount: number | null | undefined,
): string | null {
  if (
    typeof pageCount !== "number" ||
    !Number.isFinite(pageCount) ||
    pageCount <= 0
  ) {
    return null;
  }
  return `${pageCount} ${pageCount === 1 ? "page" : "pages"}`;
}

export type DocxErrorHint = {
  variant: "info" | "warning";
  title: string;
  message: string;
};

/** Extra guidance for DOCX upload errors. Unknown codes return null. */
export function docxErrorHint(code: string | undefined): DocxErrorHint | null {
  switch (code) {
    case "DOCX_EMPTY":
      return {
        variant: "info",
        title: "The DOCX is empty",
        message: "Choose a DOCX that contains your resume.",
      };
    case "DOCX_NO_TEXT":
      return {
        variant: "info",
        title: "No readable text in this DOCX",
        message:
          "No readable text was found in this DOCX. Open it in Word or Google Docs, check that the text is real text, export a new .docx, and upload it again.",
      };
    case "DOCX_ENCRYPTED":
      return {
        variant: "info",
        title: "Remove the DOCX password",
        message:
          "Password-protected DOCX files cannot be opened. Remove the password from the file and upload it again.",
      };
    case "INVALID_DOCX":
    case "DOCX_CORRUPTED":
    case "DOCX_MISSING_DOCUMENT":
      return {
        variant: "warning",
        title: "Could not read this DOCX",
        message:
          "This DOCX is damaged or incomplete. Open it in Word or Google Docs, export a new .docx file, and upload it again.",
      };
    case "DOCX_TOO_MANY_ENTRIES":
      return {
        variant: "warning",
        title: "DOCX has too many parts",
        message: "Export a simpler .docx resume and upload it again.",
      };
    case "DOCX_TOO_LARGE_UNCOMPRESSED":
      return {
        variant: "warning",
        title: "DOCX is too large when opened",
        message:
          "Remove large images or embedded files, export a simpler .docx resume, and upload it again.",
      };
    default:
      return null;
  }
}
