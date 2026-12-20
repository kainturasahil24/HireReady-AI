import { test, expect } from "@playwright/test";
import { Client } from "pg";

const email = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const password = "Password123";

test.use({ viewport: { width: 390, height: 844 } });

test.afterAll(async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
  } catch (error) {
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

test("mobile viewport: signup, dashboard and settings render", async ({ page }) => {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Mobile Student");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(password);
  // WebKit needs a brief moment for hydration before submit.
  await page.waitForTimeout(500);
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

  // Regression: on small viewports the success toast must not cover the Sign out
  // button. Firefox can keep the toast expanded while the pointer is over it.
  const signOutButton = page.getByRole("button", { name: "Sign out" });
  await expect
    .poll(
      async () => {
        const toastBox = await page.locator("[data-sonner-toast]").first().boundingBox();
        const signOutBox = await signOutButton.boundingBox();
        if (!toastBox || !signOutBox) return true;
        return (
          toastBox.x < signOutBox.x + signOutBox.width &&
          toastBox.x + toastBox.width > signOutBox.x &&
          toastBox.y < signOutBox.y + signOutBox.height &&
          toastBox.y + toastBox.height > signOutBox.y
        );
      },
      { message: "Settings saved toast must not cover Sign out", timeout: 5_000 },
    )
    .toBe(false);

  await signOutButton.click();
  await expect(page).toHaveURL(/\/login$/);
});