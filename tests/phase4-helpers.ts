import path from "node:path";
import { pathToFileURL } from "node:url";

export type TestUser = {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
};

export function fileUrl(relativePath: string): string {
  return pathToFileURL(path.resolve(relativePath)).href;
}

function escapePdfText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

export type PdfOptions = {
  pageCount?: number;
  linesPerPage?: string[][];
  passwordProtected?: boolean;
};

/**
 * Build a small, valid PDF with selectable Helvetica text.
 * Used by upload tests so no binary fixture is checked in.
 */
export function buildTestPdf(options: PdfOptions = {}): Uint8Array {
  const linesPerPage = options.linesPerPage;
  const pageCount = options.pageCount ?? linesPerPage?.length ?? 1;
  const pages: string[][] = [];
  for (let index = 0; index < pageCount; index += 1) {
    pages.push(linesPerPage?.[index] ?? ["Resume page"]);
  }

  const objects: string[] = [];
  const add = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = add("<< /Type /Pages /Kids [] /Count 0 >>");
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  const contentIds: number[] = [];
  for (const lines of pages) {
    const operations = [
      "BT",
      "/F1 12 Tf",
      "72 720 Td",
      ...lines.map((line, lineIndex) =>
        lineIndex === 0
          ? `(${escapePdfText(line)}) Tj`
          : `0 -16 Td (${escapePdfText(line)}) Tj`,
      ),
      "ET",
    ].join("\n");
    contentIds.push(
      add(`<< /Length ${operations.length} >>\nstream\n${operations}\nendstream`),
    );
  }

  const pageIds: number[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`,
      ),
    );
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(" ")}] /Count ${pages.length} >>`;

  let encryptId: number | null = null;
  if (options.passwordProtected) {
    // A Standard security handler dictionary. PDF.js requests a password as
    // soon as it sees an /Encrypt entry, before reading the page text.
    encryptId = add(
      "<< /Filter /Standard /V 1 /R 2 /O <0000000000000000000000000000000000000000000000000000000000000000> /U <0000000000000000000000000000000000000000000000000000000000000000> /P -4 >>",
    );
  }

  let output = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xref = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    output += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  const encryptEntry = encryptId ? ` /Encrypt ${encryptId} 0 R` : "";
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R${encryptEntry} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(output, "latin1"));
}

export const SAMPLE_RESUME_TEXT =
  "Jane Doe is a software engineer with experience building web applications and data pipelines using JavaScript, TypeScript, React, Node and PostgreSQL. " +
  "She led a team project and improved page speed by forty percent while writing clear tests and documentation for every release. " +
  "Jane completed a Bachelor of Science in Computer Science and built three portfolio projects with REST APIs and responsive user interfaces.";

export function resumeLines(): string[] {
  return [
    "Jane Doe - Software Engineer",
    "Built web applications with JavaScript, TypeScript, React, Node and PostgreSQL.",
    "Led a team project and improved page speed by forty percent.",
    "Wrote clear tests and documentation for every release.",
    "Built three portfolio projects with REST APIs and responsive user interfaces.",
  ];
}

export function pdfFileOptions(
  bytes: Uint8Array,
  name = "jane-resume.pdf",
  type = "application/pdf",
): File {
  return new File([bytes as BlobPart], name, { type });
}

export function multipartRequest(
  pathName: string,
  form: FormData,
  headers: Record<string, string> = {},
  stream?: ReadableStream<Uint8Array>,
): Request {
  const url = `http://localhost${pathName}`;
  if (stream) {
    return new Request(url, {
      method: "POST",
      headers: { ...headers },
      body: stream,
      duplex: "half",
    } as unknown as RequestInit);
  }
  return new Request(url, {
    method: "POST",
    headers,
    body: form,
  });
}
