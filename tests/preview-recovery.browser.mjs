import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.argv[2] || "http://localhost:3100";
const browser = await chromium.launch();
const portraitId = "fixture-recovery-portrait";
const catalog = { success: true, stylePacks: [{
  id: "fine-art",
  slug: "fine-art",
  name: "Fine Art",
  variants: [{ id: "watercolor", slug: "watercolor", name: "Watercolor" }],
}] };

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route("**/api/analytics/events", (route) => route.fulfill({ json: { success: true } }));
  await page.route("**/api/portraits/style-packs", (route) => route.fulfill({ json: catalog }));
  let portraitStatus = 403;
  await page.route(`**/api/portraits/${portraitId}`, (route) => route.fulfill({
    status: portraitStatus,
    json: portraitStatus === 200 ? {
      success: true,
      portrait: { id: portraitId, status: "pending", stylePackSlug: "fine-art", styleVariantSlug: "watercolor" },
    } : { success: false },
  }));
  await page.addInitScript(() => {
    localStorage.setItem("ic_portraitId", "unrelated-portrait");
    localStorage.setItem("ic_previewUrl", "https://example.invalid/unrelated.png");
    localStorage.setItem("ic_sourceUrl", "https://example.invalid/unrelated-original.png");
  });
  await page.goto(`${base}/portraits/create?portraitId=${portraitId}`);
  await page.getByRole("heading", { name: "Portrait unavailable" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Your portrait is ready" }).count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("ic_previewUrl")), null);
  assert.equal(await page.evaluate(() => localStorage.getItem("ic_sourceUrl")), null);

  portraitStatus = 503;
  await page.reload();
  await page.getByRole("heading", { name: "We couldn’t check your portrait" }).waitFor();
  portraitStatus = 200;
  await page.getByRole("button", { name: "Check portrait again" }).click();
  await page.getByRole("button", { name: "Generate Portrait" }).waitFor();

  await page.route("**/api/portraits/generate", (route) => route.abort("connectionfailed"));
  await page.getByRole("button", { name: "Generate Portrait" }).click();
  await page.getByRole("button", { name: "Try Again" }).waitFor({ timeout: 40000 });
  await page.getByText("We couldn't start your portrait. You can try again with the same photo.").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("portraitId"), portraitId);

  console.log("PASS: denied recovery clears unrelated cache, status retry restores access, and an unaccepted submission recovers with the same upload.");
} finally {
  await browser.close();
}
