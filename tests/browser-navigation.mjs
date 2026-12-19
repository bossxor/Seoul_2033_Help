// Optional Chromium UI check: node tests/browser-navigation.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const web = process.env.SEOUL_TEST_BASE || fileURLToPath(new URL("../web/", import.meta.url));
const overlay = process.env.SEOUL_TEST_OVERLAY;
const types = { html: "text/html", js: "text/javascript", css: "text/css" };
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
  if (!/^[\w.-]+$/.test(name) || name === "..") return res.writeHead(400).end();
  try {
    const extra = overlay && await readFile(join(overlay, name)).catch(() => null);
    const bytes = extra || await readFile(join(web, name));
    res.writeHead(200, { "Content-Type": types[name.split(".").pop()] || "application/octet-stream", "Cache-Control": "no-store" }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch(process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {});
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const target = "http://127.0.0.1:" + server.address().port;
  for (const width of [320, 1440]) {
    const context = await browser.newContext({viewport: {width, height: width === 320 ? 568 : 900}, reducedMotion: "reduce"});
    const page = await context.newPage();
    await page.goto(target);
    const search = page.getByRole("searchbox");
    await search.fill("missing-encounter-01938329");
    assert.equal(await page.locator("#detail .empty").textContent(), "다른 단어로 검색해 보세요.");
    await search.fill("");
    assert.equal(await page.locator("#detail .empty").textContent(), "검색 결과에서 인카운터를 고르세요.");
    const first = page.locator("#list .result-button").first();
    await first.focus();
    const label = await first.locator("strong").textContent();
    await page.keyboard.press("Enter");
    const title = page.locator("#detail h2");
    assert.equal(await title.textContent(), label);
    assert.equal(await title.evaluate(el => el === document.activeElement), true, "keyboard selection must enter details");
    if (width === 320) {
      assert.ok(await title.evaluate(el => el.getBoundingClientRect().top < innerHeight * 0.7), "show details above mobile fold");
    }
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").textContent(), "검색 결과로 돌아가기");
    await page.keyboard.press("Enter");
    assert.equal(await first.evaluate(el => el === document.activeElement), true, "returns to the original result");
    await page.getByRole("searchbox").fill("missing-encounter-01938329");
    assert.equal(await page.locator("#result-count").textContent(), "검색 결과 없음");
    assert.equal(await title.count(), 0, "unrelated detail must clear when results no longer match");
    await page.getByRole("searchbox").fill("들개");
    await page.locator("#list .result-button").first().click();
    assert.match(await title.textContent(), /들개/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const link = page.locator("#detail a.next").first();
    if (await link.count() > 0) {
      const original = await page.locator("#list .result-button").first().getAttribute("data-id");
      await link.focus();
      await page.keyboard.press("Enter");
      assert.equal(await title.evaluate(el => el === document.activeElement), true);
      await page.getByRole("button", {name:"검색 결과로 돌아가기"}).focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.locator("#list .result-button:focus").getAttribute("data-id"), original);
    }
    console.log("PASS", width, "keyboard details/return, no-results cleanup, pointer selection, no horizontal overflow");
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
