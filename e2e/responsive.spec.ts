import { test, expect } from "@playwright/test";
import { Client } from "pg";

const email = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const password = "Password123";

test.use({ viewport: { width: 390, height: 844 } });

test.afterAll(async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('DELETE FROM "User" WHERE email = $1', [email]);
  } finally {
    await client.end();
  }
});

test("mobile viewport: signup, dashboard and settings render", async ({ page }) => {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Mobile Student");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page
    .getByRole("dialog")
    .getByRole("navigation", { name: "Dashboard" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/settings$/);
  await expect(page.getByRole("button", { name: "Save settings" })).toBeVisible();
  await page.locator("#settings-name").fill("Mobile Student");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
});
