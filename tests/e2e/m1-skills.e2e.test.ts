// 規劃書 17 M1 回饋：路線卡底色、進度環跟著練習更新、混合頁籤不再空白。
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { screenshotPath } from "./lib/launcher";
import { endSession, startSession, type E2eSession } from "./lib/setup";

let s: E2eSession;
beforeAll(async () => { s = await startSession(9365); }, 150000);
afterAll(async () => { await endSession(s); });

it("map: transparent card heads, ring follows new answers; 混合 tab renders without errors", async () => {
  await s.cdp.evaluate(`(() => { window.__errs = []; const o = console.error; console.error = (...a) => { const t = a.map(x => x && x.stack ? x.stack : String(x)).join(" "); if (!/invalid x-api-key/.test(t)) window.__errs.push(t); o(...a); }; return 1; })()`);
  const map = JSON.parse(String(await s.cdp.evaluate(`(async () => {
    const p = app.plugins.plugins["vocab-tracker"]; const g = p.grammar;
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const ring = () => [...document.querySelectorAll(".vt-gr-ring")].find(e => e.getBoundingClientRect().height)?.getAttribute("aria-label");
    const f = app.vault.getFiles().find(f => f.name === "Grammar.md" || f.name === "文法.md");
    await app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } });
    await wait(1500);
    // read now: the live style object goes blank once a re-render detaches the element
    const cs = getComputedStyle([...document.querySelectorAll(".vt-gr-route-head")].find(e => e.getBoundingClientRect().height));
    const head = { backgroundColor: cs.backgroundColor, boxShadow: cs.boxShadow };
    const before = ring();
    const listeners = g.events.listeners?.get("attempt:add")?.size ?? 0;
    g.addAttempt({ id: "m1e2e-" + Date.now(), questionId: "q", topicId: "be-verb", objectiveId: "subject-be", at: new Date().toISOString(), correct: true, given: "is" });
    await wait(500);
    return JSON.stringify({ bg: head.backgroundColor, shadow: head.boxShadow, before, after: ring(), listeners, beAtt: g.attempts("be-verb").length });
  })()`)));
  await s.cdp.screenshot(screenshotPath("m1-map.png"));
  writeFileSync(screenshotPath("m1-map.json"), JSON.stringify(map));
  expect(map.bg).toBe("rgba(0, 0, 0, 0)");
  expect(map.shadow).toBe("none");
  expect(map.after).not.toBe(map.before);

  const mix = JSON.parse(String(await s.cdp.evaluate(`(async () => {
    const p = app.plugins.plugins["vocab-tracker"];
    p.learner.setFilter("grammar", { stages: [], topics: [], routes: ["intro", "time"], steps: ["intro/1"] });
    await p.openPracticeTab("mix", "tab");
    await new Promise(r => setTimeout(r, 2500));
    const el = [...document.querySelectorAll(".vt-pr-mix")].find(e => e.getBoundingClientRect().height);
    return JSON.stringify({ text: el?.innerText.slice(0, 300) ?? "", errs: window.__errs });
  })()`)));
  await s.cdp.screenshot(screenshotPath("m1-mix.png"));
  writeFileSync(screenshotPath("m1-mix.json"), JSON.stringify(mix));
  expect(mix.text).toContain("出題參考");
  expect(mix.text.length).toBeGreaterThan(10);
  expect(mix.errs).toEqual([]);
});
