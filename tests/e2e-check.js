/*
 * Browser end-to-end checks for the ATLAS site.
 *
 * Needs a running static server and Playwright with Chromium:
 *
 *   python3 -m http.server 8080 --directory docs &
 *   npm install --no-save playwright && npx playwright install chromium
 *   BASE=http://127.0.0.1:8080/ node tests/e2e-check.js
 *
 * PLAYWRIGHT_PATH can point at an existing playwright module.
 * Screenshots are written when SCREENSHOT_DIR is set.
 */
"use strict";

const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const BASE = process.env.BASE || "http://127.0.0.1:8080/";
const SHOTS = process.env.SCREENSHOT_DIR || "";

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

function shot(page, name) {
  return SHOTS ? page.screenshot({ path: path.join(SHOTS, name), fullPage: false }) : null;
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const external = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(BASE) && !url.startsWith("data:")) external.push(url);
  });
  page.on("pageerror", (error) => check("no page error", false, error.message));

  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector("#entries .entry");

  check("title", (await page.title()).includes("ATLAS"));
  check(
    "entry stat is a number",
    /^[\d,]+$/.test((await page.locator("#stat-entries").textContent()).trim()),
    await page.locator("#stat-entries").textContent()
  );
  check(
    "categories rendered",
    (await page.locator("#cat-list button").count()) >= 11,
    String(await page.locator("#cat-list button").count())
  );
  check(
    "entries rendered",
    (await page.locator("#entries .entry").count()) === 40,
    String(await page.locator("#entries .entry").count())
  );

  // Search
  await page.fill("#q", "ransomware");
  await page.waitForTimeout(350);
  const resultText = (await page.locator("#result").textContent()).trim();
  check("search updates result", /entry|entries/.test(resultText) && !resultText.startsWith("0 "), resultText);
  check(
    "search highlights",
    (await page.locator("#entries mark").count()) > 0,
    String(await page.locator("#entries mark").count())
  );

  // Clear + category filter
  await page.fill("#q", "");
  await page.waitForTimeout(300);
  await page.locator('#cat-list button[data-cat="privacy-anonymity"]').click();
  await page.waitForTimeout(250);
  const catText = (await page.locator("#result").textContent()).trim();
  check("category filter applies", /entries of [\d,]+/.test(catText), catText);
  check("active chip", (await page.locator("#active-filters .chip").count()) === 1);
  check("url has cat", page.url().includes("cat=privacy-anonymity"), page.url());

  // Type filter
  await page.selectOption("#type-filter", "tool");
  await page.waitForTimeout(200);
  const narrowed = parseInt((await page.locator("#result").textContent()).replace(/,/g, ""), 10);
  check("type filter narrows", narrowed > 0, String(narrowed));

  // Reset via chips
  await page.locator("#active-filters .chip button").first().click();
  await page.locator("#active-filters .chip button").first().click();
  await page.waitForTimeout(200);
  check("filters cleared", (await page.locator("#active-filters .chip").count()) === 0);

  // Deep link
  await page.goto(BASE + "?cat=osint-reconnaissance&sort=az", { waitUntil: "networkidle" });
  await page.waitForSelector("#entries .entry");
  check("deep link category", (await page.locator("#result").textContent()).includes("of"));
  check("deep link select", (await page.locator("#sort").inputValue()) === "az");
  check(
    "alphabetical order",
    (await page.locator("#entries .entry-title").first().textContent()).trim().toLowerCase() <=
      (await page.locator("#entries .entry-title").nth(1).textContent()).trim().toLowerCase()
  );

  // Submission: duplicate
  await page.locator("#submit-open").click();
  await page.waitForTimeout(200);
  check("dialog opens", await page.locator("#submit").evaluate((el) => el.open));
  await page.fill("#f-url", "https://github.com/0x1bd/TorMod/?utm_source=x");
  await page.waitForTimeout(200);
  check(
    "duplicate warning",
    (await page.locator("#dup-note").textContent()).includes("Already listed"),
    await page.locator("#dup-note").textContent()
  );
  await page.fill("#f-title", "TorMod duplicate");
  await page.selectOption("#f-category", "onion-search-discovery");
  await page.locator("#submit-go").click();
  await page.waitForTimeout(200);
  check("duplicate blocks submit", (await page.locator("#e-url").textContent()).includes("Already listed"));

  // Submission: valid
  await page.fill("#f-url", "https://example.org/atlas-e2e?utm_campaign=test");
  await page.fill("#f-title", "ATLAS E2E");
  await page.selectOption("#f-category", "resource-lists-directories");
  await page.selectOption("#f-type", "tool");
  await page.fill("#f-desc", "A test submission.");
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: 5000 }).catch(() => null),
    page.locator("#submit-go").click()
  ]);
  await page.waitForTimeout(300);
  check("success panel", await page.locator("#submit-done").isVisible());
  check(
    "issue url prefilled",
    (await page.locator("#submit-link").getAttribute("href")).startsWith(
      "https://github.com/apt-6/atlas/issues/new?"
    ),
    await page.locator("#submit-link").getAttribute("href")
  );
  check("popup opened", Boolean(popup), popup ? popup.url() : "none");
  if (popup) await popup.close();

  await page.locator("#submit-back").click();
  await page.locator("#submit-cancel").click();

  // Copy button
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator("#entries .copy-btn").first().click();
  await page.waitForTimeout(200);
  check("copy toast", (await page.locator("#toast").textContent()).includes("copied"));

  // Keyboard shortcut
  await page.keyboard.press("/");
  check("slash focuses search", (await page.evaluate(() => document.activeElement.id)) === "q");

  // Mobile
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mpage = await mobile.newPage();
  await mpage.goto(BASE, { waitUntil: "networkidle" });
  await mpage.waitForSelector("#entries .entry");
  const overflow = await mpage.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  check("no mobile horizontal overflow", overflow <= 0, String(overflow));
  const navHeight = await mpage.locator(".nav").evaluate((el) => el.getBoundingClientRect().height);
  check("mobile nav single row", navHeight < 48, navHeight.toFixed(1));
  await shot(mpage, "atlas-mobile.png");
  await mobile.close();

  check("no external requests", external.length === 0, external.slice(0, 3).join(", "));

  await shot(page, "atlas-desktop.png");
  await browser.close();

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
