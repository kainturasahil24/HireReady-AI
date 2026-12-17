import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk } from "@/lib/http";
import { MAX_PDF_BYTES, MAX_PDF_LABEL, PDF_MIME_TYPE } from "@/lib/resume/constants";
import { PdfError } from "@/lib/resume/errors";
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

// The PDF size limit plus room for multipart headers and boundaries.
const MAX_UPLOAD_BODY_BYTES = MAX_PDF_BYTES + 64 * 1024;

function fileTooLarge() {
  return new PdfError(
    "FILE_TOO_LARGE",
    413,
    `The PDF is too large. The maximum size is ${MAX_PDF_LABEL}.`,
  );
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
      if (raw.reason === "too_large") throw fileTooLarge();
      return jsonError(
        400,
        "INVALID_FORM_DATA",
        "Send the PDF as multipart form data with a field named file.",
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
        "Send the PDF as multipart form data with a field named file.",
      );
    }

    const entry = form.get("file");
    if (!entry || typeof entry === "string" || typeof entry.arrayBuffer !== "function") {
      return jsonError(
        422,
        "FILE_MISSING",
        "Choose a PDF file to upload.",
        { file: ["Choose a PDF file to upload."] },
      );
    }
    const file = entry as File;

    // 1. Declared MIME type and size.
    assertPdfFile({ type: file.type, size: file.size });

    const bytes = new Uint8Array(await file.arrayBuffer());
    // Read the size before parsing: PDF.js takes ownership of the byte buffer.
    const fileSize = bytes.byteLength;
    if (fileSize > MAX_PDF_BYTES) {
      throw fileTooLarge();
    }

    // 2. File signature: the content must start with "%PDF-".
    assertPdfSignature(bytes);

    // 3. Text extraction. Rejects scanned, corrupted and password-protected PDFs.
    const { text, pageCount } = await extractResumeText(bytes);

    const fileName = cleanFileName(file.name);
    const title = titleFromFileName(fileName);

    // 4. Save only the metadata and the extracted text, not the PDF file.
    const saved = await saveUploadedResume({
      userId: user.id,
      title,
      content: text,
      fileName,
      fileSize,
      mimeType: PDF_MIME_TYPE,
      pageCount,
    });

    return jsonOk(saved, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
