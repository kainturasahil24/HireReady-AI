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

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    // Reject clearly oversized requests before reading the whole form body.
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_PDF_BYTES + 64 * 1024) {
      throw new PdfError(
        "FILE_TOO_LARGE",
        413,
        `The PDF is too large. The maximum size is ${MAX_PDF_LABEL}.`,
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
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
      throw new PdfError(
        "FILE_TOO_LARGE",
        413,
        `The PDF is too large. The maximum size is ${MAX_PDF_LABEL}.`,
      );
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
