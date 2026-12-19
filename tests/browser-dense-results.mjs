// Optional Chromium dense/large-text UI check: node tests/browser-dense-results.mjs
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
  const context = await browser.newContext({viewport:{width:320,height:568},reducedMotion:"reduce"});
  const page = await context.newPage();
  await page.goto(target);
  const results = page.locator("#list button"), more=page.getByRole("button",{name:"결과 더 보기"});
  assert.equal(await results.count(),50);
  for (const count of [100,150]) {
    await more.focus();
    await page.keyboard.press("Enter");
    assert.equal(await results.count(),count);
    assert.equal(await results.nth(count-50).evaluate(el=>el===document.activeElement),true);
  }
  const nth=results.nth(119);
  await nth.focus();
  const id=await nth.getAttribute("data-id");
  const label=await nth.locator("strong").textContent();
  const scrollBefore=await page.locator(".list-pane").evaluate(el=>el.scrollTop);
  assert.ok(scrollBefore>0);
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#detail h2").textContent(),label);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#list button:focus").getAttribute("data-id"),id);
  const search=page.getByRole("searchbox");
  await search.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText(label);
  assert.ok(await results.count()>=1);
  assert.equal(await page.locator("#detail h2").textContent(),label);
  await page.getByRole("button",{name:"검색 결과로 돌아가기"}).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#list button:focus").getAttribute("data-id"),id);
  await search.focus();
  await page.keyboard.press("Control+a");
  await search.fill("");
  assert.equal(await results.count(),50);
  await page.getByRole("button",{name:"검색 결과로 돌아가기"}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),id,
    "broadening the filter must not strand a retained detail beyond the first page");
  assert.equal(await results.count(),51,"do not render thousands of intervening rows");
  await more.click();
  await more.click();
  assert.equal(await results.count(),150,"the extra return result is folded into paging without a duplicate");
  assert.equal(await results.evaluateAll((nodes,id)=>nodes.filter(n=>n.dataset.id===id).length,id),1);
  await search.focus();
  await page.keyboard.insertText("no-such-scene-08438");
  assert.equal(await results.count(),0);
  assert.equal(await page.locator("#detail h2").count(),0);
  await search.fill("다산콜센터");
  await page.addStyleTag({content:":root{font-size:200% !important}"});
  await page.getByRole("button",{name:/다산콜센터 · 8/}).first().click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  console.log("PASS pushed dense results 50→100→150 and focus page increments, selected #120 return, keyboard query retaining original ID, clear no results, longest-token sample at 200% no horizontal overflow");
} finally {
  await browser.close();
  server.close();
}
