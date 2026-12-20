import { Client } from "pg";

import { test, expect } from "./fixtures";

import { buildTestPdf, resumeLines } from "../tests/phase4-helpers";

const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const password = "Password123";

const JOB_DESCRIPTION =
  "We are hiring a software engineer with strong JavaScript, TypeScript, React, Node and PostgreSQL skills. Experience with Docker is preferred. You will build reliable web applications and work with a team to ship quality features.";

test.afterAll(async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
  } catch (error) {
    // Report cleanup failures instead of hiding them. Connection resets from
    // the dev server are benign and are logged but not rethrown.
    const isConnectionReset =
      error instanceof Error &&
      /ECONNRESET|connection reset|Connection terminated/i.test(error.message);
    if (isConnectionReset) {
      console.warn("E2E cleanup: connection reset, ignoring.", error.message);
    } else {
      console.error("E2E cleanup failed:", error);
      throw error;
    }
  } finally {
    await client.end().catch((error) => {
      console.warn("E2E cleanup: client end failed.", error);
    });
  }
});

test("critical browser flows: auth, upload, AI tools, results, logout and login", async ({
  page,
  context,
  request,
}) => {
  const pdf = buildTestPdf({ linesPerPage: [resumeLines()] });

  // 1. Sign up through the browser.
  await page.goto("/signup");
  const signupForm = page.locator("form").filter({ hasText: "Create your account" });
  await expect(signupForm).toBeVisible();
  await signupForm.locator("#auth-name").waitFor({ state: "visible" });
  await signupForm.locator("#auth-email").waitFor({ state: "visible" });
  await signupForm.locator("#auth-password").waitFor({ state: "visible" });
  await signupForm.locator("#auth-name").fill("E2E Student");
  await signupForm.locator("#auth-email").fill(email);
  await signupForm.locator("#auth-password").fill(password);
  await signupForm.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Dashboard" });

  // 2. Dashboard navigation + resume upload and analysis.
  await nav.getByRole("link", { name: "Resume Analyzer" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resume-analyzer$/);
  await expect(page.getByRole("heading", { name: "Resume Analyzer" })).toBeVisible();

  await page.locator("#resume-file").setInputFiles({
    name: "jane-e2e-resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdf),
  });
  await page.locator("#analyzer-target-role").fill("Software Engineer");
  await page.getByRole("button", { name: /Upload & analyze/i }).click();
  await expect(page.getByText("Analysis saved")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: "ATS compatibility estimate" }),
  ).toBeVisible();

  // 3. Resume improvement and accept one suggestion.
  await nav.getByRole("link", { name: "Resume Improver" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resume-improver$/);
  await expect(page.getByRole("heading", { name: "Resume Improver" })).toBeVisible();
  await page.locator("#improver-role").fill("Software Engineer");
  await page.getByRole("button", { name: /Improve resume/i }).click();
  await expect(page.getByText("Before and after suggestions")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("What changed").first()).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.getByText(/1 accepted change saved/i)).toBeVisible();

  // 4. Job matching.
  await nav.getByRole("link", { name: "Job Matcher" }).click();
  await expect(page).toHaveURL(/\/dashboard\/job-matcher$/);
  await expect(page.getByRole("heading", { name: "Job Matcher" })).toBeVisible();
  await page.locator("#matcher-title").fill("Software Engineer");
  await page.locator("#matcher-company").fill("Example Co");
  await page.locator("#matcher-job").fill(JOB_DESCRIPTION);
  await page.getByRole("button", { name: /Analyze Match/i }).click();
  await expect(
    page.getByRole("heading", { name: "Skill gap" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: "Matched skills" }),
  ).toBeVisible();

  // 5. Mock interview: 3 questions, invalid answer, then complete the session.
  await nav.getByRole("link", { name: "AI Mock Interview" }).click();
  await expect(page).toHaveURL(/\/dashboard\/mock-interview$/);
  await expect(
    page.getByRole("heading", { name: "AI Mock Interview" }),
  ).toBeVisible();

  await page.locator("#interview-count").click();
  await page.getByRole("option", { name: "3 questions" }).click();
  await page.locator("#role").fill("Software Engineer");

  // Empty answer must be rejected client-side.
  await page.getByRole("button", { name: /Start interview/i }).click();
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await page.getByRole("button", { name: /Submit answer/i }).click();
  await expect(page.getByText("Write an answer before you continue.")).toBeVisible();

  for (let index = 0; index < 3; index += 1) {
    await page
      .locator("#interview-answer")
      .fill(`I built a React app and wrote tests for each feature. Round ${index + 1}.`);
    await page.getByRole("button", { name: /Submit answer/i }).click();
    if (index < 2) {
      await expect(
        page.getByText(`Feedback on answer ${index + 1}`),
      ).toBeVisible({ timeout: 30_000 });
      await page.getByRole("button", { name: /Next question/i }).click();
      await expect(page.getByText(`Question ${index + 2} of 3`)).toBeVisible();
    }
  }
  await expect(page.getByText("Interview complete")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Topic-wise performance")).toBeVisible();

  // 6. Learning roadmap generation and progress update.
  await nav.getByRole("link", { name: "Career Roadmap" }).click();
  await expect(page).toHaveURL(/\/dashboard\/career-roadmap$/);
  await expect(page.getByRole("heading", { name: "Career Roadmap" })).toBeVisible();
  await page.locator("#roadmap-role").fill("Data Analyst");
  await page.locator("#roadmap-hours").fill("5");
  await page.getByRole("button", { name: /Generate roadmap/i }).click();
  await expect(
    page.getByRole("heading", { name: "Phase 1: Testing tasks" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Recommended next steps")).toBeVisible();

  const progressResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/roadmap/progress") &&
      response.request().method() === "POST",
  );
  await page.getByRole("checkbox").first().check();
  expect((await progressResponse).status()).toBe(200);
  await expect(page.getByText("1 / 2")).toBeVisible();

  // 7. Results page shows the saved workflows.
  await nav.getByRole("link", { name: "Results" }).click();
  await expect(page).toHaveURL(/\/dashboard\/results$/);
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Resume analysis · Software Engineer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Resume improvement · Software Engineer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Job match · Software Engineer at Example Co" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Mock interview · Software Engineer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Career roadmap · Data Analyst" }),
  ).toBeVisible();

  // 8. Logout, verify protected pages and APIs reject the session.
  const cookies = await context.cookies();
  const sessionCookie = cookies.find((cookie) => cookie.name === "hireready_session");
  expect(sessionCookie).toBeTruthy();
  const oldToken = sessionCookie?.value ?? "";

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  expect((await page.request.get("/api/results")).status()).toBe(401);
  expect((await page.request.get("/api/settings")).status()).toBe(401);

  const oldSessionResponse = await request.get("/api/results", {
    headers: { cookie: `hireready_session=${oldToken}` },
  });
  expect(oldSessionResponse.status()).toBe(401);

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  const loginForm = page.locator("form").filter({ hasText: "Welcome back" });
  await expect(loginForm).toBeVisible();
  await loginForm.locator("#auth-email").waitFor({ state: "visible" });
  await loginForm.locator("#auth-password").waitFor({ state: "visible" });
  await loginForm.getByRole("button", { name: "Sign in" }).waitFor({ state: "visible" });
  // Allow React hydration to attach submit handlers in WebKit.
  await page.waitForTimeout(500);

  // 9. Login again and confirm saved data is still present.
  await loginForm.locator("#auth-email").fill(email);
  await loginForm.locator("#auth-password").fill(password);
  await loginForm.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Dashboard" })
    .getByRole("link", { name: "Results" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/results$/);
  await expect(
    page.getByRole("heading", { name: "Career roadmap · Data Analyst" }),
  ).toBeVisible();
});
