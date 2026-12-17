import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { generateDownloadToken, validateDownloadToken } from "../lib/services/download-token";

test("accepts signed links, checks expiry after signature, and fails closed without a key", () => {
  const oldSecret = process.env.DOWNLOAD_TOKEN_SECRET;
  const oldStripe = process.env.STRIPE_WEBHOOK_SECRET;
  try {
    process.env.DOWNLOAD_TOKEN_SECRET = "fixture-secret";
    const live = generateDownloadToken("order-test");
    assert.deepEqual(validateDownloadToken(live), { valid: true, orderId: "order-test" });

    const payload = "order-test.100";
    const mac = createHmac("sha256", "fixture-secret").update(payload).digest("hex");
    assert.equal(validateDownloadToken(Buffer.from(`${payload}.${mac}`).toString("base64url")).error, "expired");
    assert.equal(validateDownloadToken(Buffer.from(`${payload}.invalid`).toString("base64url")).error, "invalid");

    delete process.env.DOWNLOAD_TOKEN_SECRET;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    assert.throws(() => generateDownloadToken("order-test"), /not configured/);
    assert.equal(validateDownloadToken(live).valid, false);
  } finally {
    if (oldSecret === undefined) delete process.env.DOWNLOAD_TOKEN_SECRET;
    else process.env.DOWNLOAD_TOKEN_SECRET = oldSecret;
    if (oldStripe === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = oldStripe;
  }
});

test("a retried delivery keeps the original order expiry", () => {
  const original = process.env.DOWNLOAD_TOKEN_SECRET;
  try {
    process.env.DOWNLOAD_TOKEN_SECRET = "fixture-secret";
    const expiry = new Date(Date.now() + 3600_000);
    const token = generateDownloadToken("order-test", expiry);
    assert.equal(Buffer.from(token, "base64url").toString().split(".")[1], String(expiry.getTime()));
    assert.equal(validateDownloadToken(token).valid, true);
  } finally {
    if (original === undefined) delete process.env.DOWNLOAD_TOKEN_SECRET;
    else process.env.DOWNLOAD_TOKEN_SECRET = original;
  }
});
