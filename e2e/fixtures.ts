import { test as base, expect } from "@playwright/test";

import { createPageMonitor, type PageMonitor } from "./helpers/page-monitor";

type Fixtures = {
  pageMonitor: PageMonitor;
};

/**
 * Tests that import this fixture get console, page error, failed request and
 * 5xx monitoring automatically for the whole test.
 */
export const test = base.extend<Fixtures>({
  pageMonitor: [
    async ({ page }, use) => {
      const monitor = createPageMonitor(page);
      await use(monitor);
      monitor.assertClean();
    },
    { auto: true },
  ],
});

export { expect };
