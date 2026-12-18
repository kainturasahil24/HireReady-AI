import { test, expect } from "@playwright/test";
import { Client } from "pg";

const PASSWORD = "Password123";
const WRONG = "WrongPassword999";

function uniqueEmail() {
  return `acctdel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function cleanup(email: string) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
  } catch (error) {
    const isConnectionReset =
      error instanceof Error && /ECONNRESET|connection reset|Connection terminated/i.test(error.message);
    if (!isConnectionReset) console.error("cleanup failed:", error);
  } finally {
    await client.end().catch(() => {});
  }
}

async function waitForHydration(page: import("@playwright/test").Page, selector: string) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return (
      !!el &&
      Object.keys(el).some(
        (key) => key.startsWith("__reactProps$") || key.startsWith("__reactFiber$"),
      )
    );
  }, selector);
}

function randomIp() {
  return `127.0.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}`;
}

async function signup(page: import("@playwright/test").Page, email: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() });
  await page.goto("/signup");
  const form = page.locator("form").filter({ hasText: "Create your account" });
  await expect(form).toBeVisible();
  await waitForHydration(page, "#auth-email");
  await form.locator("#auth-name").fill("Delete Test");
  await form.locator("#auth-email").fill(email);
  await form.locator("#auth-password").fill(PASSWORD);
  await form.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("account deletion: incorrect password keeps account active", async ({ page }) => {
  const email = uniqueEmail();
  try {
    await signup(page, email);
    await page.goto("/dashboard/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await waitForHydration(page, "#delete-password");

    await page.locator("#delete-password").fill(WRONG);
    await page.getByLabel(/I understand this will permanently delete/i).check();
    await page.getByRole("button", { name: "Delete my account" }).click();

    await expect(page.getByText("Password is incorrect.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard\/settings$/);
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(200);
  } finally {
    await cleanup(email);
  }
});

test("account deletion: checkbox required to enable submit", async ({ page }) => {
  const email = uniqueEmail();
  try {
    await signup(page, email);
    await page.goto("/dashboard/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await waitForHydration(page, "#delete-password");
    await page.locator("#delete-password").fill(PASSWORD);
    await expect(page.getByRole("button", { name: "Delete my account" })).toBeDisabled();
  } finally {
    await cleanup(email);
  }
});

test("account deletion: successful deletion redirects and invalidates session", async ({ page, context }) => {
  const email = uniqueEmail();
  try {
    await signup(page, email);
    await page.goto("/dashboard/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await waitForHydration(page, "#delete-password");
    await page.locator("#delete-password").fill(PASSWORD);
    await page.getByLabel(/I understand this will permanently delete/i).check();
    await page.getByRole("button", { name: "Delete my account" }).click();

    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(401);

    const client = new Client(process.env.DATABASE_URL!);
    await client.connect();
    const res = await client.query('SELECT 1 FROM "public"."User" WHERE email = $1', [email]);
    await client.end();
    expect(res.rowCount).toBe(0);
  } finally {
    await cleanup(email);
  }
});

test("account deletion: CSRF rejection on cross-origin delete", async ({ page, request }) => {
  const email = uniqueEmail();
  try {
    await signup(page, email);
    const response = await request.delete("/api/auth/account", {
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      data: { password: PASSWORD },
    });
    expect(response.status()).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe("CSRF_REJECTED");
  } finally {
    await cleanup(email);
  }
});