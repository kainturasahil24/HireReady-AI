import { test, expect } from "@playwright/test";

const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet-portrait", width: 768, height: 1024 },
  { name: "tablet-landscape", width: 1024, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
];

for (const vp of viewports) {
  test.describe(`${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("login and signup render without horizontal overflow", async ({ page }) => {
      for (const path of ["/login", "/signup"]) {
        await page.goto(path);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        expect(overflow).toBe(false);
        await expect(page.getByRole("button", { name: /Sign in|Create account/ })).toBeVisible();
      }
    });

    test("dashboard navigation and settings render", async ({ page }) => {
      // Signup first.
      const email = `resp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
      await page.setExtraHTTPHeaders({
        "x-forwarded-for": `127.0.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}`,
      });
      try {
        await page.goto("/signup");
        const form = page.locator("form").filter({ hasText: "Create your account" });
        await expect(form).toBeVisible();
        await page.waitForFunction(() => {
          const el = document.querySelector("#auth-email");
          return (
            !!el &&
            Object.keys(el).some(
              (key) => key.startsWith("__reactProps$") || key.startsWith("__reactFiber$"),
            )
          );
        });
        await form.locator("#auth-name").fill("Resp User");
        await form.locator("#auth-email").fill(email);
        await form.locator("#auth-password").fill("Password123");
        await form.getByRole("button", { name: "Create account" }).click();
        await expect(page).toHaveURL(/\/dashboard$/);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        expect(overflow).toBe(false);

        await page.goto("/dashboard/settings");
        await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Save settings" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();

        const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        expect(overflow2).toBe(false);
      } finally {
        const connectionString = process.env.DATABASE_URL;
        if (connectionString) {
          const { Client } = await import("pg");
          const client = new Client({ connectionString });
          await client.connect();
          await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
          await client.end();
        }
      }
    });
  });
}