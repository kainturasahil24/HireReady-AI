import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk } from "@/lib/http";
import {
  DOCX_MIME_TYPE,
  MAX_PDF_LABEL,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  PDF_MIME_TYPE,
} from "@/lib/resume/constants";
import {
  assertDocxFile,
  assertDocxSignature,
  extractDocxText,
} from "@/lib/resume/docx";
import { DocxError, PdfError } from "@/lib/resume/errors";
import {
  assertPdfFile,
  assertPdfSignature,
  cleanFileName,
  extractResumeText,
  titleFromFileName,
} from "@/lib/resume/pdf";
import { saveUploadedResume } from "@/lib/server/resumes";
import { readLimitedBody } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import { enforceWriteRateLimit } from "@/lib/server/rate-limit";

// The upload size limit plus room for multipart headers and boundaries.
const MAX_UPLOAD_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

type ResumeFormat = "pdf" | "docx";

function fileTooLarge() {
  return new PdfError(
    "FILE_TOO_LARGE",
    413,
    `The PDF is too large. The maximum size is ${MAX_PDF_LABEL}.`,
  );
}

function docxTooLarge() {
  return new DocxError(
    "FILE_TOO_LARGE",
    413,
    `The DOCX is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`,
  );
}

function normalizedMime(type: string): string {
  return type.toLowerCase().split(";")[0].trim();
}

/** Select the format only when the MIME type and file extension agree. */
function detectResumeFormat(file: File): ResumeFormat | null {
  const mime = normalizedMime(file.type);
  const baseName = file.name.split(/[\\/]/).pop() ?? "";
  const lowerName = baseName.toLowerCase();

  if (mime === PDF_MIME_TYPE && lowerName.endsWith(".pdf")) return "pdf";
  if (mime === DOCX_MIME_TYPE && lowerName.endsWith(".docx")) return "docx";
  return null;
}

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const limited = await enforceWriteRateLimit(
      "upload",
      user.id,
      getClientIp(request),
      "upload",
    );
    if (limited) return limited;

    // Bound the whole multipart body, including chunked requests without
    // Content-Length, before parsing it into a File.
    const raw = await readLimitedBody(request, MAX_UPLOAD_BODY_BYTES);
    if (!raw.ok) {
      if (raw.reason === "too_large") {
        return jsonError(
          413,
          "FILE_TOO_LARGE",
          `The file is too large. The maximum size is ${MAX_UPLOAD_LABEL}.`,
        );
      }
      return jsonError(
        400,
        "INVALID_FORM_DATA",
        "Send the file as multipart form data with a field named file.",
      );
    }

    let form: FormData;
    try {
      const contentType = request.headers.get("content-type") ?? "";
      form = await new Response(raw.bytes as BodyInit, {
        headers: { "content-type": contentType },
      }).formData();
    } catch {
      return jsonError(
        400,
        "INVALID_FORM_DATA",
        "Send the file as multipart form data with a field named file.",
      );
    }

    const entry = form.get("file");
    if (!entry || typeof entry === "string" || typeof entry.arrayBuffer !== "function") {
      return jsonError(
        422,
        "FILE_MISSING",
        "Choose a PDF or DOCX file to upload.",
        { file: ["Choose a PDF or DOCX file to upload."] },
      );
    }
    const file = entry as File;

    const format = detectResumeFormat(file);
    if (!format) {
      return jsonError(
        415,
        "UNSUPPORTED_FILE_TYPE",
        "Only PDF and DOCX files are accepted. Upload a .pdf or .docx file.",
      );
    }

    let fileName: string;
    let title: string;
    let text: string;
    let fileSize: number;
    let mimeType: string;
    let pageCount: number;

    if (format === "pdf") {
      // Existing PDF flow remains unchanged.
      assertPdfFile({ type: file.type, size: file.size });

      const bytes = new Uint8Array(await file.arrayBuffer());
      // Read the size before parsing: PDF.js takes ownership of the byte buffer.
      fileSize = bytes.byteLength;
      if (fileSize > MAX_UPLOAD_BYTES) {
        throw fileTooLarge();
      }

      assertPdfSignature(bytes);
      const extracted = await extractResumeText(bytes);
      text = extracted.text;
      pageCount = extracted.pageCount;
      mimeType = PDF_MIME_TYPE;
      fileName = cleanFileName(file.name);
      title = titleFromFileName(fileName);
    } else {
      assertDocxFile({ type: file.type, size: file.size, name: file.name });

      const bytes = new Uint8Array(await file.arrayBuffer());
      fileSize = bytes.byteLength;
      if (fileSize > MAX_UPLOAD_BYTES) {
        throw docxTooLarge();
      }

      assertDocxSignature(bytes);
      const extracted = await extractDocxText(bytes);
      text = extracted.text;
      pageCount = 0;
      mimeType = DOCX_MIME_TYPE;
      fileName = cleanFileName(file.name, "resume.docx");
      title = titleFromFileName(fileName);
    }

    // Save only the metadata and extracted text, never the original bytes.
    const saved = await saveUploadedResume({
      userId: user.id,
      title,
      content: text,
      fileName,
      fileSize,
      mimeType,
      pageCount,
    });

    return jsonOk(saved, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
