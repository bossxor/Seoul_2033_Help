import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.SEOUL_TEST_BASE || fileURLToPath(new URL("../web/", import.meta.url));
const seed = {nodes:[
  { id: "a", title: "합성 골목 초입", story: "접근", choices: [
    { text: "앞문", nextId: "b" }, { text: "뒷문", nextId: "b" },
  ] },
  { id: "b", title: "합성 중간 장면", story: "다음 선택", body: "장면 설명 뒤에 나오는 합성 원문입니다. ".repeat(20), choices: [
    { text: "잠시 더 보기", nextId: "b" }, { text: "복도로 이동", nextId: "c" },
  ] },
  { id: "c", title: "합성 복도 끝", story: "도착", choices: [{ text:"초입 재방문", nextId:"a" }] },
  { id: "other", title: "합성 다른 인카운터", choices: [] },
]};
const mime = {html:"text/html", css:"text/css", js:"text/javascript"};
const server = createServer(async (req,res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
  if (!/^[\w.-]+$/.test(path) || path==="." || path==="..") return res.writeHead(400).end();
  if (path==="encounters.data.js") {
    return res.writeHead(200, {"Content-Type":"text/javascript"})
      .end("window.S2033={SEED:" + JSON.stringify(seed) + "};");
  }
  try {
    const data = await readFile(join(root,path));
    res.writeHead(200,{"Content-Type":mime[path.split(".").pop()] || "application/octet-stream"}).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch(process.env.CHROMIUM_BIN
  ? {executablePath:process.env.CHROMIUM_BIN,args:["--no-sandbox","--disable-dev-shm-usage"]} : {});
try {
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  for (const width of [320,390,1440]) {
    const page = await browser.newPage({viewport:{width,height:850},reducedMotion:"reduce"});
    try {
      await page.route("**/*", route => new URL(route.request().url()).origin===url?route.continue():route.abort());
      await page.goto(url);
      await page.evaluate(zoom => { document.body.style.zoom = String(zoom); }, width === 320 ? 1.25 : width === 390 ? 1.5 : 2);
      const search = page.getByRole("searchbox", {name:"검색"});
      await search.fill("초입");
      // A related choice can also match the query; select the intended initial result.
      const initial = page.getByRole("button",{name:/합성 골목 초입/});
      const enter = async control => { await control.focus(); await page.keyboard.press("Enter"); };
      const active = locator => locator.evaluate(node=>document.activeElement===node);
      const heading = title => page.getByRole("heading",{name:title,exact:true});
      const previous = page.getByRole("button",{name:"이전 장면"});
      await enter(initial);
      assert(await active(heading("합성 골목 초입")));
      assert.equal(await previous.count(),0);
      const second = page.getByRole("link",{name:/다음: 합성 중간 장면/}).nth(1);
      await enter(second);
      assert(await active(heading("합성 중간 장면")));
      await page.locator("details.body summary").click();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,"long scene text fits at larger zoom");
      await enter(page.getByRole("link",{name:/다음: 합성 복도 끝/}));
      assert(await active(heading("합성 복도 끝")));

      if (process.env.EXPECT_FIXED==="0") {
        assert.equal(await previous.count(),0);
        await enter(page.getByRole("button",{name:"검색 결과로 돌아가기"}));
        assert(await active(initial), "the only route is back to the initial search result");
        console.log(width,"two choice-led hops cannot go one scene back");
        continue;
      }

      await enter(previous);
      assert(await active(page.getByRole("link",{name:/다음: 합성 복도 끝/})));
      await enter(previous);
      assert(await active(second),"restore the second of two links to the same scene");
      assert.equal(await previous.count(),0);
      await enter(second);
      await enter(page.getByRole("link",{name:/다음: 합성 중간 장면/}));
      assert(await heading("합성 중간 장면").isVisible(),"self-link does not add history or leave the scene");
      await enter(previous);
      assert(await heading("합성 골목 초입").isVisible(),"self-link did not duplicate middle scene");

      await enter(second);
      await enter(page.getByRole("link",{name:/다음: 합성 복도 끝/}));
      await enter(page.getByRole("link",{name:/다음: 합성 골목 초입/}));
      await enter(previous);
      assert(await heading("합성 복도 끝").isVisible(),"short cycles can unwind in browsing order");
      await enter(page.getByRole("button",{name:"검색 결과로 돌아가기"}));
      assert(await active(initial),"original search result remains reachable from the branch");
      await search.fill("합성");
      assert.equal(await previous.count(),0,"a new query clears the old path even if its detail still matches");
      assert(await active(search));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      if (width === 390) {
        await enter(initial);
        const traversed = await page.evaluate(() => {
          const directions = ["b", "c", "a"];
          for (let i = 0; i < 60; i += 1) {
            document.querySelector('a.next[data-next="' + directions[i % 3] + '"]').click();
          }
          let count = 0, control;
          while ((control = document.querySelector(".back-scene")) && count < 70) {
            control.click();
            count += 1;
          }
          return count;
        });
        assert.equal(traversed,50,"cycle traversal retains only the latest 50 scene transitions");
      }
      console.log(width,"back twice, exact link focus, self/cycle guard and new-query reset");
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
