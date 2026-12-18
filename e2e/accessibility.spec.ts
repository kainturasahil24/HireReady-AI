import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { Client } from "pg";

const PASSWORD = "Password123";
const viewports = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
];

function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function randomIp() {
  return `10.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}`;
}

async function cleanup(email: string) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  const client = new Client({ connectionString });
  try {
    await client.connect();
    await client.query('DELETE FROM "public"."User" WHERE email = $1', [email]);
  } catch {
    // Best-effort cleanup.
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

async function scan(page: import("@playwright/test").Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const violations = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => n.target.join(" ")),
  }));
  if (violations.length > 0) {
    console.log(`AXE[${label}] ${violations.length} violations`, JSON.stringify(violations, null, 2));
  }
  return violations;
}

for (const vp of viewports) {
  test.describe(`accessibility ${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("login and signup pages have no axe violations", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
      const loginViolations = await scan(page, `${vp.name}/login`);
      expect(loginViolations).toEqual([]);

      await page.goto("/signup");
      await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
      const signupViolations = await scan(page, `${vp.name}/signup`);
      expect(signupViolations).toEqual([]);
    });

    test("dashboard, settings, resume analyzer have no axe violations", async ({ page }) => {
      const email = uniqueEmail(`axe-${vp.name.replace("-", "")}`);
      await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() });
      try {
        await page.goto("/signup");
        const form = page.locator("form").filter({ hasText: "Create your account" });
        await expect(form).toBeVisible();
        await waitForHydration(page, "#auth-email");
        await form.locator("#auth-name").fill("Axe User");
        await form.locator("#auth-email").fill(email);
        await form.locator("#auth-password").fill(PASSWORD);
        await form.getByRole("button", { name: "Create account" }).click();
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
        await page.waitForLoadState("networkidle");

        expect(await scan(page, `${vp.name}/dashboard`)).toEqual([]);

        await page.goto("/dashboard/settings");
        await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
        await waitForHydration(page, "#delete-password");
        await expect(page.getByRole("button", { name: "Save settings" })).toBeVisible();
        await page.waitForLoadState("networkidle");
        expect(await scan(page, `${vp.name}/settings`)).toEqual([]);

        await page.goto("/dashboard/resume-analyzer");
        await expect(page.getByRole("heading", { name: "Resume Analyzer" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Upload & analyze" })).toBeVisible();
        await page.waitForLoadState("networkidle");
        expect(await scan(page, `${vp.name}/resume-analyzer`)).toEqual([]);
      } finally {
        await cleanup(email);
      }
    });
  });
}
