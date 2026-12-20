import { getDocumentProxy } from "unpdf";
import { Client } from "pg";

import { test, expect } from "./fixtures";
import { buildTestDocx, buildTestPdf, resumeLines } from "../tests/phase4-helpers";
import {
  DOCX_MIME_TYPE,
  MAX_UPLOAD_BYTES,
  PDF_MIME_TYPE,
} from "../src/lib/resume/constants";

const email = `e2e-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const pdfEmail = `e2e-upload-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const oversizedPdfEmail = `e2e-upload-oversized-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const password = "Password123";

test.afterAll(async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    for (const target of [email, pdfEmail, oversizedPdfEmail]) {
      await client.query('DELETE FROM "public"."User" WHERE email = $1', [target]);
    }
  } catch (error) {
    console.warn("E2E cleanup failed:", error);
  } finally {
    await client.end().catch(() => {});
  }
});

test("resume analyzer supports DOCX upload, safe errors and page metadata", async ({
  page,
}) => {
  await page.goto("/signup");
  const signupForm = page.locator("form").filter({ hasText: "Create your account" });
  await expect(signupForm).toBeVisible();
  await signupForm.locator("#auth-name").fill("E2E DOCX Student");
  await signupForm.locator("#auth-email").fill(email);
  await signupForm.locator("#auth-password").fill(password);
  await signupForm.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/dashboard/resume-analyzer");
  await expect(page.getByRole("heading", { name: "Resume Analyzer" })).toBeVisible();

  const input = page.locator("#resume-file");
  await expect(input).toHaveAttribute(
    "accept",
    ".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  await expect(page.getByText(/PDF or DOCX/i).first()).toBeVisible();

  // Wrong file type is rejected in the browser.
  await input.setInputFiles({
    name: "resume.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Not a resume document."),
  });
  await expect(
    page.getByText("Only PDF and DOCX files are supported. Choose a .pdf or .docx file."),
  ).toBeVisible();

  // Oversized DOCX is rejected in the browser.
  await input.setInputFiles({
    name: "oversized.docx",
    mimeType: DOCX_MIME_TYPE,
    buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1),
  });
  await expect(
    page.getByText("The DOCX is too large. The maximum size is 4 MB."),
  ).toBeVisible();

  // Server DOCX error message and hint are shown safely.
  await input.setInputFiles({
    name: "fake.docx",
    mimeType: DOCX_MIME_TYPE,
    buffer: Buffer.from("This is not a DOCX archive."),
  });
  await expect(page.getByText("fake.docx")).toBeVisible();
  await page.getByRole("button", { name: /Upload & analyze/i }).click();
  await expect(page.getByText("Code: INVALID_DOCX")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Could not read this DOCX")).toBeVisible();

  // Valid DOCX upload succeeds and shows the filename without "0 pages".
  const docx = await buildTestDocx();
  await input.setInputFiles({
    name: "Jane_Doe_Resume.docx",
    mimeType: DOCX_MIME_TYPE,
    buffer: Buffer.from(docx),
  });
  await page.getByRole("button", { name: /Upload & analyze/i }).click();
  await expect(page.getByText("Analysis saved")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: "ATS compatibility estimate" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Read .* characters from Jane_Doe_Resume\.docx\./),
  ).toBeVisible();
  await expect(page.getByText(/\b0 pages?\b/)).toHaveCount(0);
});

test("PDF page count and format-neutral resume controls work on desktop and mobile", async ({
  page,
}) => {
  await page.goto("/signup");
  const signupForm = page.locator("form").filter({ hasText: "Create your account" });
  await expect(signupForm).toBeVisible();
  await signupForm.locator("#auth-name").fill("E2E PDF Student");
  await signupForm.locator("#auth-email").fill(pdfEmail);
  await signupForm.locator("#auth-password").fill(password);
  await signupForm.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // PDF upload still shows its page count.
  await page.goto("/dashboard/resume-analyzer");
  await expect(page.getByText(/PDF or DOCX/i).first()).toBeVisible();
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });
  await page.locator("#resume-file").setInputFiles({
    name: "Jane_Doe_Resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdf),
  });
  await page.getByRole("button", { name: /Upload & analyze/i }).click();
  await expect(page.getByText("Analysis saved")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByText(/Read .* characters from 1 page of Jane_Doe_Resume\.pdf\./),
  ).toBeVisible();

  // Job Matcher and Resume Improver use format-neutral labels.
  await page.goto("/dashboard/job-matcher");
  await expect(page.getByRole("heading", { name: "Job Matcher" })).toBeVisible();
  await expect(page.getByText("From your uploaded resumes")).toBeVisible();
  await expect(page.getByText("Uploaded PDF")).toHaveCount(0);
  await expect(page.getByText("uploaded PDF resumes")).toHaveCount(0);

  await page.goto("/dashboard/resume-improver");
  await expect(page.getByRole("heading", { name: "Resume Improver" })).toBeVisible();
  await expect(page.locator("#improver-resume")).toBeVisible();
  await expect(page.getByText("Uploaded PDF")).toHaveCount(0);

  // Mock Interview and Career Roadmap show "Uploaded resume".
  await page.goto("/dashboard/mock-interview");
  await expect(page.getByRole("heading", { name: "AI Mock Interview" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Uploaded resume" })).toBeVisible();
  await expect(page.getByText("Uploaded PDF")).toHaveCount(0);

  await page.goto("/dashboard/career-roadmap");
  await expect(page.getByRole("heading", { name: "Career Roadmap" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Uploaded resume" })).toBeVisible();
  await expect(page.getByText("Uploaded PDF")).toHaveCount(0);

  // Mobile layout stays usable without horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  const mobilePages: { path: string; heading: string }[] = [
    { path: "/dashboard/resume-analyzer", heading: "Resume Analyzer" },
    { path: "/dashboard/job-matcher", heading: "Job Matcher" },
    { path: "/dashboard/resume-improver", heading: "Resume Improver" },
    { path: "/dashboard/mock-interview", heading: "AI Mock Interview" },
    { path: "/dashboard/career-roadmap", heading: "Career Roadmap" },
  ];
  for (const item of mobilePages) {
    await page.goto(item.path);
    await expect(page.getByRole("heading", { name: item.heading })).toBeVisible();
    const overflow = await page.evaluate(() => {
      const viewport = window.innerWidth;
      if (document.documentElement.scrollWidth <= viewport + 1) {
        return { result: false, offenders: [] as string[] };
      }
      const wide = Array.from(document.querySelectorAll("body *")).filter(
        (element) => element.getBoundingClientRect().right > viewport + 1,
      );
      const offenders = wide
        .filter(
          (element) =>
            !Array.from(element.children).some((child) =>
              wide.includes(child),
            ),
        )
        .slice(0, 5)
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return `${element.tagName.toLowerCase()}#${element.id} right=${Math.round(rect.right)} width=${Math.round(rect.width)} text="${(element.textContent ?? "").trim().slice(0, 60)}"`;
        });
      return { result: true, offenders };
    });
    expect(overflow.result, `${item.path}: ${overflow.offenders.join(" | ")}`).toBe(
      false,
    );
  }
});

test("oversized valid PDF is rejected in the UI and API without saving a resume", async ({
  page,
}) => {
  await page.goto("/signup");
  const signupForm = page.locator("form").filter({ hasText: "Create your account" });
  await expect(signupForm).toBeVisible();
  await signupForm.locator("#auth-name").fill("E2E Oversized PDF Student");
  await signupForm.locator("#auth-email").fill(oversizedPdfEmail);
  await signupForm.locator("#auth-password").fill(password);
  await signupForm.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const oversizedPdf = buildTestPdf({
    linesPerPage: [resumeLines()],
    fillerBytes: MAX_UPLOAD_BYTES + 1,
  });
  expect(oversizedPdf.byteLength).toBeGreaterThan(MAX_UPLOAD_BYTES);

  // The fixture must be a valid PDF, not random bytes with a PDF extension.
  // PDF.js takes ownership of the parsed buffer, so validate a copy.
  const parsed = await getDocumentProxy(new Uint8Array(oversizedPdf), {
    verbosity: 0,
  });
  expect(parsed.numPages).toBe(1);
  await parsed.loadingTask.destroy();

  await page.goto("/dashboard/resume-analyzer");
  await expect(page.getByRole("heading", { name: "Resume Analyzer" })).toBeVisible();

  // UI flow: the browser rejects the oversized PDF with a clear message.
  await page.locator("#resume-file").setInputFiles({
    name: "oversized-resume.pdf",
    mimeType: PDF_MIME_TYPE,
    buffer: Buffer.from(oversizedPdf),
  });
  await expect(
    page.getByText("The PDF is too large. The maximum size is 4 MB."),
  ).toBeVisible();
  await expect(page.getByText("Analysis saved")).toHaveCount(0);

  // API flow: the authenticated server still rejects the same valid PDF.
  const response = await page.request.post("/api/resume/upload", {
    headers: { origin: "https://127.0.0.1:3101" },
    multipart: {
      file: {
        name: "oversized-resume.pdf",
        mimeType: PDF_MIME_TYPE,
        buffer: Buffer.from(oversizedPdf),
      },
    },
  });
  expect(response.status()).toBe(413);
  const body = await response.json();
  expect(body).toEqual({
    ok: false,
    error: {
      code: "FILE_TOO_LARGE",
      message: "The PDF is too large. The maximum size is 4 MB.",
    },
  });

  // No resume record or analysis is created for this user.
  const listResponse = await page.request.get("/api/resumes");
  expect(listResponse.status()).toBe(200);
  expect(await listResponse.json()).toEqual({ ok: true, data: [] });
  await expect(page.getByText("Analysis saved")).toHaveCount(0);
});
