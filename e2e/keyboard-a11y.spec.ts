import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

const PASSWORD = "Password123";
const viewports = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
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

async function waitForHydration(page: Page, selector: string) {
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

type FocusInfo = {
  tag: string;
  id: string;
  type: string;
  name: string;
  text: string;
  hasFocusIndicator: boolean;
};

async function activeFocus(page: Page): Promise<FocusInfo | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    const outline =
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth || "0") > 0;
    const shadow = Boolean(style.boxShadow && style.boxShadow !== "none");
    let indicator = outline || shadow;
    if (el instanceof HTMLInputElement && el.type === "file") {
      const label = el.closest("label");
      if (label) {
        const labelShadow = getComputedStyle(label).boxShadow;
        indicator = indicator || Boolean(labelShadow && labelShadow !== "none");
      }
    }
    const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id,
      type: el instanceof HTMLInputElement ? el.type : "",
      name: (el.getAttribute("aria-label") || text).trim().slice(0, 80),
      text,
      hasFocusIndicator: indicator,
    };
  });
}

async function tabUntil(page: Page, predicate: (info: FocusInfo) => boolean, max = 40) {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press("Tab");
    const info = await activeFocus(page);
    if (info && predicate(info)) return info;
  }
  throw new Error("Could not reach target element with Tab");
}

for (const vp of viewports) {
  test.describe(`keyboard ${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("login and signup keyboard order and focus visibility", async ({ page }) => {
      for (const path of ["/login", "/signup"]) {
        await page.goto(path);
        await expect(page.getByRole("button", { name: /Sign in|Create account/ })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

        const focusableIds: string[] = [];
        const missingIndicator: string[] = [];
        for (let i = 0; i < 12; i += 1) {
          await page.keyboard.press("Tab");
          const info = await activeFocus(page);
          if (!info) continue;
          if (!info.hasFocusIndicator) {
            missingIndicator.push(`${info.tag}#${info.id}:${info.name}`);
          }
          if (info.id) focusableIds.push(info.id);
          if (focusableIds.includes("auth-email") && focusableIds.includes("auth-password")) {
            const submitText = path === "/login" ? "Sign in" : "Create account";
            if (info.name.includes(submitText)) break;
          }
        }
        expect(focusableIds.indexOf("auth-email")).toBeGreaterThanOrEqual(0);
        expect(focusableIds.indexOf("auth-password")).toBeGreaterThan(
          focusableIds.indexOf("auth-email"),
        );
        expect(missingIndicator, `${path} elements without visible focus`).toEqual([]);
      }
    });

    test("dashboard navigation, settings and analyzer keyboard behavior", async ({ page }) => {
      const email = uniqueEmail(`kbd-${vp.name.replace("-", "")}`);
      await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() });
      try {
        await page.goto("/signup");
        const form = page.locator("form").filter({ hasText: "Create your account" });
        await expect(form).toBeVisible();
        await waitForHydration(page, "#auth-email");
        await form.locator("#auth-name").fill("Keyboard User");
        await form.locator("#auth-email").fill(email);
        await form.locator("#auth-password").fill(PASSWORD);
        await form.getByRole("button", { name: "Create account" }).click();
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
        await page.waitForLoadState("networkidle");

        // No layout overflow at this viewport.
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          ),
        ).toBe(false);

        // Mobile/tablet navigation dialog keyboard behavior.
        if (vp.width < 1024) {
          const menuButton = page.getByRole("button", { name: "Open navigation menu" });
          await expect(menuButton).toBeVisible();
          if (test.info().project.name === "webkit") {
            // WebKit skips buttons with Tab by default (Safari behavior).
            // Focus the button, then verify the keyboard dialog flow.
            await menuButton.focus();
          } else {
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            const reached = await tabUntil(page, (info) => info.name.includes("Open navigation"));
            expect(reached.hasFocusIndicator).toBe(true);
          }
          await page.keyboard.press("Enter");
          const dialog = page.getByRole("dialog");
          await expect(dialog).toBeVisible();
          await page.keyboard.press("Tab");
          const inside = await page.evaluate(
            () => Boolean(document.activeElement?.closest('[role="dialog"]')),
          );
          expect(inside).toBe(true);
          await page.keyboard.press("Escape");
          await expect(dialog).toBeHidden();
          await expect
            .poll(async () =>
              page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""),
            )
            .toContain("Open navigation menu");
        }

        // Settings keyboard access and focus visibility.
        await page.goto("/dashboard/settings");
        await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
        await waitForHydration(page, "#delete-password");
        await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          ),
        ).toBe(false);

        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const deletePassword = await tabUntil(page, (info) => info.id === "delete-password");
        expect(deletePassword.hasFocusIndicator).toBe(true);
        await page.keyboard.type("test");
        const checkboxFocus = await tabUntil(
          page,
          (info) => info.tag === "input" && info.type === "checkbox",
        );
        expect(checkboxFocus.hasFocusIndicator).toBe(true);

        // Resume analyzer keyboard access, focus visibility and overflow.
        await page.goto("/dashboard/resume-analyzer");
        await expect(page.getByRole("heading", { name: "Resume Analyzer" })).toBeVisible();
        await waitForHydration(page, "#resume-file");
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          ),
        ).toBe(false);

        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const fileInput = await tabUntil(page, (info) => info.id === "resume-file");
        expect(fileInput.hasFocusIndicator).toBe(true);
        const targetRole = await tabUntil(page, (info) => info.id === "analyzer-target-role");
        expect(targetRole.hasFocusIndicator).toBe(true);
      } finally {
        await cleanup(email);
      }
    });
  });
}
