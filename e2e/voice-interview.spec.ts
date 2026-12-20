import { Client } from "pg";

import { test, expect } from "./fixtures";
import { SAMPLE_RESUME_TEXT } from "../tests/phase4-helpers";

const PASSWORD = "Password123";
const createdEmails: string[] = [];

type VoiceMockMode = "granted" | "not-allowed" | "audio-capture" | "init-failure";

type VoiceState = {
  mode: VoiceMockMode;
  instances: number;
  starts: number;
  stops: number;
  aborts: number;
  active: number;
  speechSpeaks: number;
  speechCancels: number;
  getUserMediaCalls: number;
};

function uniqueEmail() {
  const email = `e2e-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  return email;
}

function randomIp() {
  return `127.0.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}`;
}

test.afterAll(async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || createdEmails.length === 0) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    for (const email of createdEmails) {
      await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
    }
  } catch (error) {
    console.warn("E2E cleanup failed:", error);
  } finally {
    await client.end().catch(() => {});
  }
});

async function installVoiceMock(page: import("@playwright/test").Page, mode: VoiceMockMode) {
  await page.addInitScript((initialMode: VoiceMockMode) => {
    const state = {
      mode: initialMode,
      instances: 0,
      starts: 0,
      stops: 0,
      aborts: 0,
      active: 0,
      speechSpeaks: 0,
      speechCancels: 0,
      getUserMediaCalls: 0,
    };
    (window as unknown as { __voiceMock: typeof state }).__voiceMock = state;

    if (navigator.mediaDevices) {
      try {
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: () => {
            state.getUserMediaCalls += 1;
            return Promise.reject(new Error("getUserMedia should not be called."));
          },
        });
      } catch {
        // The app does not use getUserMedia; this is only an extra spy.
      }
    }

    class MockSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = "";
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: { error?: string }) => void) | null = null;
      onend: (() => void) | null = null;

      constructor() {
        state.instances += 1;
        (window as unknown as { __activeRecognition: MockSpeechRecognition }).__activeRecognition = this;
      }

      start() {
        state.starts += 1;
        (window as unknown as { __activeRecognition: MockSpeechRecognition }).__activeRecognition = this;
        const currentMode = state.mode;
        if (currentMode === "init-failure") {
          throw new Error("Simulated recognition initialization failure.");
        }
        if (currentMode === "not-allowed" || currentMode === "audio-capture") {
          const code = currentMode === "not-allowed" ? "not-allowed" : "audio-capture";
          window.setTimeout(() => {
            this.onerror?.({ error: code });
          }, 0);
          return;
        }
        state.active += 1;
      }

      stop() {
        state.stops += 1;
        if (state.active > 0) state.active -= 1;
        window.setTimeout(() => this.onend?.(), 0);
      }

      abort() {
        state.aborts += 1;
        state.active = 0;
        window.setTimeout(() => this.onend?.(), 0);
      }

      emitTranscript(text: string) {
        this.onresult?.({
          resultIndex: 0,
          results: [{ 0: { transcript: text }, isFinal: true, length: 1 }],
        });
      }
    }

    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });

    class MockUtterance {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: MockUtterance,
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        cancel() {
          state.speechCancels += 1;
        },
        speak() {
          state.speechSpeaks += 1;
        },
      },
    });
  }, mode);
}

async function readVoiceState(page: import("@playwright/test").Page): Promise<VoiceState> {
  return page.evaluate(() => {
    const mock = (window as unknown as { __voiceMock?: VoiceState }).__voiceMock;
    if (!mock) throw new Error("Voice mock is not installed.");
    return {
      mode: mock.mode,
      instances: mock.instances,
      starts: mock.starts,
      stops: mock.stops,
      aborts: mock.aborts,
      active: mock.active,
      speechSpeaks: mock.speechSpeaks,
      speechCancels: mock.speechCancels,
      getUserMediaCalls: mock.getUserMediaCalls,
    };
  });
}

async function setVoiceMode(
  page: import("@playwright/test").Page,
  mode: VoiceMockMode,
) {
  await page.evaluate((nextMode) => {
    const mock = (window as unknown as { __voiceMock?: { mode: string } }).__voiceMock;
    if (!mock) throw new Error("Voice mock is not installed.");
    mock.mode = nextMode;
  }, mode);
}

async function emitTranscript(
  page: import("@playwright/test").Page,
  text: string,
) {
  await page.evaluate((nextText) => {
    const mock = (
      window as unknown as {
        __activeRecognition?: { emitTranscript: (value: string) => void };
      }
    ).__activeRecognition;
    if (!mock) throw new Error("No active recognition mock.");
    mock.emitTranscript(nextText);
  }, text);
}

async function signupAndOpenInterview(
  page: import("@playwright/test").Page,
  email: string,
) {
  // Use a per-test client IP so signup and interview limits do not collide
  // with earlier tests that share the per-run client IP.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() });
  await page.goto("/signup");
  const signupForm = page.locator("form").filter({ hasText: "Create your account" });
  await expect(signupForm).toBeVisible();
  await signupForm.locator("#auth-name").fill("E2E Voice Student");
  await signupForm.locator("#auth-email").fill(email);
  await signupForm.locator("#auth-password").fill(PASSWORD);
  await signupForm.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/dashboard/mock-interview");
  await expect(page.getByRole("heading", { name: "AI Mock Interview" })).toBeVisible();
}

async function startTextInterview(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.locator("#resume-text").fill(SAMPLE_RESUME_TEXT);
  await page.locator("#role").fill("Software Engineer");
  await page.locator("#interview-count").click();
  await page.getByRole("option", { name: "3 questions" }).click();
  await page.getByRole("button", { name: /Start interview/i }).click();
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
}

test("voice: unsupported browsers show a safe text fallback", async ({
  page,
  browserName,
}) => {
  // WebKit has no SpeechRecognition API in this build, so use the real
  // unsupported state there. Chromium and Firefox expose the API on secure
  // origins, so simulate an unsupported browser for this scenario.
  if (browserName !== "webkit") {
    await page.addInitScript(() => {
      Object.defineProperty(window, "SpeechRecognition", {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(window, "webkitSpeechRecognition", {
        configurable: true,
        value: undefined,
      });
    });
  }

  await signupAndOpenInterview(page, uniqueEmail());
  await startTextInterview(page);

  await expect(
    page.getByText("Voice input is not supported in this browser. Use the text box."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Start mic" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop mic" })).toHaveCount(0);

  // The text fallback must still complete the answer flow.
  await page
    .locator("#interview-answer")
    .fill("I built a responsive web application and tested each feature before release.");
  await page.getByRole("button", { name: /Submit answer/i }).click();
  await expect(page.getByText("Feedback on answer 1")).toBeVisible({
    timeout: 30_000,
  });
});

test("voice: no recognition starts before the user clicks Start mic; Stop mic and End interview stop listening", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  test.skip(browserName === "webkit", "SpeechRecognition is not available in WebKit.");
  // Playwright's Firefox driver does not support the microphone permission.
  if (browserName === "chromium") {
    await context.grantPermissions(["microphone"], {
      origin: baseURL ?? "https://127.0.0.1:3101",
    });
  }
  await installVoiceMock(page, "granted");

  await signupAndOpenInterview(page, uniqueEmail());
  await startTextInterview(page);

  if (browserName === "chromium") {
    const permission = await page.evaluate(async () => {
      const result = await navigator.permissions.query({
        name: "microphone" as PermissionName,
      });
      return result.state;
    });
    expect(permission).toBe("granted");
  }

  let state = await readVoiceState(page);
  expect(state.instances).toBe(1);
  expect(state.starts).toBe(0);
  expect(state.active).toBe(0);
  expect(state.getUserMediaCalls).toBe(0);

  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(page.getByRole("button", { name: "Stop mic" })).toBeVisible();
  state = await readVoiceState(page);
  expect(state.starts).toBe(1);
  expect(state.active).toBe(1);

  await page.getByRole("button", { name: "Stop mic" }).click();
  await expect(page.getByRole("button", { name: "Start mic" })).toBeVisible();
  state = await readVoiceState(page);
  expect(state.stops).toBe(1);
  expect(state.active).toBe(0);

  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(page.getByRole("button", { name: "Stop mic" })).toBeVisible();
  await page.getByRole("button", { name: "End interview" }).click();
  await expect(
    page.getByRole("heading", { name: "Set up your mock interview" }),
  ).toBeVisible();
  state = await readVoiceState(page);
  expect(state.active).toBe(0);
  expect(state.stops + state.aborts).toBeGreaterThanOrEqual(2);
});

test("voice: denied permission, missing microphone, and start failure show safe errors", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "SpeechRecognition is not available in WebKit.");
  await installVoiceMock(page, "not-allowed");

  await signupAndOpenInterview(page, uniqueEmail());
  await startTextInterview(page);

  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(
    page.getByText(
      "Microphone permission was denied. Allow microphone access in your browser, then try again.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Start mic" })).toBeVisible();
  expect((await readVoiceState(page)).active).toBe(0);

  await setVoiceMode(page, "audio-capture");
  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(page.getByText("No microphone was found. Connect a microphone and try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start mic" })).toBeVisible();
  expect((await readVoiceState(page)).active).toBe(0);

  await setVoiceMode(page, "init-failure");
  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(
    page.getByText(
      "Could not start the microphone. Check your browser settings and try again.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Start mic" })).toBeVisible();
  expect((await readVoiceState(page)).active).toBe(0);
});

test("voice: navigating away stops active recognition and cancels speech synthesis", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  test.skip(browserName === "webkit", "SpeechRecognition is not available in WebKit.");
  if (browserName === "chromium") {
    await context.grantPermissions(["microphone"], {
      origin: baseURL ?? "https://127.0.0.1:3101",
    });
  }
  await installVoiceMock(page, "granted");

  await signupAndOpenInterview(page, uniqueEmail());
  await startTextInterview(page);
  await page.getByRole("button", { name: "Start mic" }).click();
  await expect(page.getByRole("button", { name: "Stop mic" })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Dashboard" })
    .getByRole("link", { name: "Overview" })
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const state = await readVoiceState(page);
  expect(state.active).toBe(0);
  expect(state.aborts).toBeGreaterThanOrEqual(1);
  expect(state.speechCancels).toBeGreaterThanOrEqual(1);
});

test("voice: simulated transcripts complete an interview, persist results, and keep content out of logs", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  test.skip(browserName === "webkit", "SpeechRecognition is not available in WebKit.");
  if (browserName === "chromium") {
    await context.grantPermissions(["microphone"], {
      origin: baseURL ?? "https://127.0.0.1:3101",
    });
  }
  await installVoiceMock(page, "granted");

  const consoleMessages: string[] = [];
  const mediaRequests: string[] = [];
  page.on("console", (message) => consoleMessages.push(message.text()));
  page.on("request", (request) => {
    const type = request.resourceType();
    if (
      type === "media" ||
      request.url().startsWith("blob:") ||
      request.url().startsWith("data:")
    ) {
      mediaRequests.push(`${type} ${request.url()}`);
    }
  });

  const email = uniqueEmail();
  await signupAndOpenInterview(page, email);
  const cookies = await context.cookies();
  const sessionToken = cookies.find((cookie) => cookie.name === "hireready_session")?.value ?? "";
  expect(sessionToken.length).toBeGreaterThan(0);

  await startTextInterview(page);

  for (let index = 0; index < 3; index += 1) {
    const transcript = `I built a React app and wrote tests for each feature. Voice answer ${index + 1}.`;
    await page.getByRole("button", { name: "Start mic" }).click();
    await expect(page.getByRole("button", { name: "Stop mic" })).toBeVisible();
    await emitTranscript(page, transcript);
    await expect(page.locator("#interview-answer")).toHaveValue(transcript);

    await page.getByRole("button", { name: /Submit answer/i }).click();
    if (index < 2) {
      await expect(page.getByText(`Feedback on answer ${index + 1}`)).toBeVisible({
        timeout: 30_000,
      });
      const state = await readVoiceState(page);
      expect(state.active).toBe(0);
      await page.getByRole("button", { name: /Next question/i }).click();
      await expect(page.getByText(`Question ${index + 2} of 3`)).toBeVisible();
    } else {
      await expect(page.getByText("Interview complete")).toBeVisible({
        timeout: 30_000,
      });
    }
  }

  const finalState = await readVoiceState(page);
  expect(finalState.active).toBe(0);
  expect(finalState.getUserMediaCalls).toBe(0);
  expect(mediaRequests).toEqual([]);
  expect(consoleMessages.some((line) => line.includes(PASSWORD))).toBe(false);
  expect(consoleMessages.some((line) => line.includes(sessionToken))).toBe(false);
  expect(consoleMessages.some((line) => line.includes("Voice answer 1"))).toBe(false);
  expect(consoleMessages.some((line) => line.includes(email))).toBe(false);

  const resultsResponse = await page.request.get(
    "/api/results?type=MOCK_INTERVIEW",
  );
  expect(resultsResponse.status()).toBe(200);
  const resultsBody = await resultsResponse.json();
  expect(resultsBody.ok).toBe(true);
  expect(
    resultsBody.data.items.some(
      (item: { type: string; title?: string }) =>
        item.type === "MOCK_INTERVIEW" &&
        typeof item.title === "string" &&
        item.title.includes("Software Engineer"),
    ),
  ).toBe(true);

  await page.goto("/dashboard/results");
  await expect(
    page.getByRole("heading", { name: "Mock interview · Software Engineer" }),
  ).toBeVisible();
});
