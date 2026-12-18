import assert from "node:assert/strict";
import { test } from "node:test";

import { generateToken, hashToken, TOKEN_EXPIRY } from "../src/lib/server/tokens";
import {
  getEmailProvider,
  resetEmailProvider,
  sendVerificationEmail,
  sendPasswordResetEmail,
} from "../src/lib/server/email";

test("tokens: generateToken returns raw and hash", () => {
  const { raw, hash } = generateToken();
  assert.equal(typeof raw, "string");
  assert.equal(raw.length, 64); // 32 bytes hex
  assert.equal(typeof hash, "string");
  assert.equal(hash.length, 64); // SHA-256 hex
  assert.notEqual(raw, hash);
});

test("tokens: hashToken is deterministic", () => {
  const raw = "abc123";
  const h1 = hashToken(raw);
  const h2 = hashToken(raw);
  assert.equal(h1, h2);
});

test("tokens: generateToken hash matches hashToken", () => {
  const { raw, hash } = generateToken();
  assert.equal(hashToken(raw), hash);
});

test("tokens: two generated tokens are unique", () => {
  const t1 = generateToken();
  const t2 = generateToken();
  assert.notEqual(t1.raw, t2.raw);
  assert.notEqual(t1.hash, t2.hash);
});

test("tokens: TOKEN_EXPIRY has correct values", () => {
  assert.equal(TOKEN_EXPIRY.emailVerification, 24 * 60 * 60 * 1000);
  assert.equal(TOKEN_EXPIRY.passwordReset, 60 * 60 * 1000);
});

test("email: no-op provider when not configured", async () => {
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;
  resetEmailProvider();
  const provider = getEmailProvider();
  const result = await provider.send({
    to: "test@example.com",
    subject: "Test",
    html: "<p>test</p>",
    text: "test",
  });
  assert.equal(result.ok, false);
});

test("email: sendVerificationEmail returns not-ok when unconfigured", async () => {
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;
  resetEmailProvider();
  const result = await sendVerificationEmail(
    "test@example.com",
    "http://localhost:3000/verify?token=abc",
  );
  assert.equal(result.ok, false);
});

test("email: sendPasswordResetEmail returns not-ok when unconfigured", async () => {
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;
  resetEmailProvider();
  const result = await sendPasswordResetEmail(
    "test@example.com",
    "http://localhost:3000/reset?token=abc",
  );
  assert.equal(result.ok, false);
});

test("email: no-op provider does not log recipient or subject", async () => {
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;
  resetEmailProvider();

  const originalWarn = console.warn;
  const originalError = console.error;
  let captured = "";
  console.warn = (...args: unknown[]) => {
    captured += args.map(String).join(" ");
  };
  console.error = (...args: unknown[]) => {
    captured += args.map(String).join(" ");
  };

  try {
    const provider = getEmailProvider();
    await provider.send({
      to: "secret@example.com",
      subject: "Secret Subject",
      html: "<p>test</p>",
      text: "test",
    });
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }

  assert.ok(!captured.includes("secret@example.com"));
  assert.ok(!captured.includes("Secret Subject"));
  assert.ok(captured.includes("not configured"));
});