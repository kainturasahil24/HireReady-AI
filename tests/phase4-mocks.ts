import { mock } from "node:test";

import { AuthError } from "../src/lib/auth/errors";
import { fileUrl, type TestUser } from "./phase4-helpers";

let currentUser: TestUser | null = null;

/** Install an ESM module mock using the current Node `exports` option. */
export function mockModuleExports(
  specifier: string,
  moduleExports: Record<string, unknown>,
): void {
  mock.module(
    specifier,
    { exports: moduleExports } as unknown as Parameters<typeof mock.module>[1],
  );
}

/** Set the user returned by the mocked auth guard. Null means signed out. */
export function setMockUser(user: TestUser | null): void {
  currentUser = user;
}

/** Mock only the auth guard, so route handlers can be tested in-process. */
export function installAuthMock(): void {
  mockModuleExports(fileUrl("src/lib/auth/session.ts"), {
    requireUser: async () => {
      if (!currentUser) {
        throw new AuthError("UNAUTHENTICATED", "Sign in to use this feature.");
      }
      return currentUser;
    },
    getCurrentUser: async () => currentUser,
  });
}

let geminiQueue: unknown[] = [];
let geminiCallCount = 0;
const geminiCalls: { system: string; prompt: string }[] = [];

/** Queue responses or Error objects for the mocked Gemini gateway. */
export function queueGeminiResponses(responses: unknown[]): void {
  geminiQueue = [...responses];
}

export function resetGeminiMock(): void {
  geminiQueue = [];
  geminiCallCount = 0;
  geminiCalls.length = 0;
}

export function getGeminiCallCount(): number {
  return geminiCallCount;
}

export function getGeminiCalls(): { system: string; prompt: string }[] {
  return geminiCalls;
}

/**
 * Replace generateStructured with a queue-backed stub. The real gateway
 * validation and error mapping are tested separately without this mock.
 */
export function installGeminiMock(): void {
  mockModuleExports(fileUrl("src/lib/ai/gemini.ts"), {
    generateStructured: async (options: { system: string; prompt: string }) => {
      geminiCallCount += 1;
      geminiCalls.push({ system: options.system, prompt: options.prompt });
      const next = geminiQueue.shift();
      if (next instanceof Error) throw next;
      if (next === undefined) {
        throw new Error("No mock Gemini response was queued.");
      }
      return next;
    },
  });
}

/** Replace Next's dynamic-rendering guard when calling GET handlers directly. */
export async function installConnectionMock(): Promise<void> {
  const actual = await import("next/server");
  mockModuleExports(fileUrl("node_modules/next/server.js"), {
    ...actual,
    connection: async () => {},
  });
}
