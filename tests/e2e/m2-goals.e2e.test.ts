// 規劃書 17 M2 我的目標: preset goal on the map's tab, modules, ＋ 加入, and
// 練還缺的 — the goal bar, the goal's own pool lane and the round summary.
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { screenshotPath } from "./lib/launcher";
import { endSession, startSession, type E2eSession } from "./lib/setup";

let s: E2eSession;
beforeAll(async () => { s = await startSession(9373); }, 150000);
afterAll(async () => { await endSession(s); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log: Record<string, unknown> = {};
const save = () => writeFileSync(screenshotPath("m2.json"), JSON.stringify(log, null, 1));
const ev = async <T>(js: string): Promise<T> => JSON.parse(String(await s.cdp.evaluate(js))) as T;

it("我的目標 end to end", async () => {
  await s.cdp.evaluate(`(() => { window.__errs = []; const o = console.error; console.error = (...a) => { const t = a.map(x => x && x.stack ? x.stack : String(x)).join(" "); if (!/x-api-key|personalize|DNA analyze|dictionary fetch failed/.test(t)) window.__errs.push(t); o(...a); }; addEventListener("error", e => window.__errs.push(String(e.error?.stack ?? e.message))); return 1; })()`);
  // Map → 我的目標 tab (empty)
  await s.cdp.evaluate(`(async () => { const f = app.vault.getFiles().find(f => f.name === "Grammar.md"); await app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } }); return 1; })()`);
  await wait(1500);
  log.empty = await ev(`(async () => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    const tabs = vis(".vt-gr-tab").map(b => b.textContent);
    vis(".vt-gr-tab")[1].click();
    await new Promise(r => setTimeout(r, 400));
    return JSON.stringify({ tabs, text: vis(".vt-goal-page")[0]?.innerText ?? "" });
  })()`);
  // + 新增目標 → modal with 9 presets → pick 寫過去的工作經歷
  log.modal = await ev(`(async () => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    vis(".vt-goal-pill.is-add")[0].click();
    await new Promise(r => setTimeout(r, 500));
    const presets = vis(".vt-goal-preset").map(b => b.innerText.replace(/\\n/g, " / "));
    return JSON.stringify({ presets, input: !!vis(".vt-goal-new-input")[0] });
  })()`);
  await s.cdp.screenshot(screenshotPath("m2-modal.png"));
  log.created = await ev(`(async () => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    vis(".vt-goal-preset").find(b => b.innerText.includes("寫過去的工作經歷")).click();
    await new Promise(r => setTimeout(r, 800));
    const p = app.plugins.plugins["vocab-tracker"];
    return JSON.stringify({ goals: p.goals.list().map(g => g.id), modalOpen: !!vis(".vt-goal-modal")[0], page: vis(".vt-goal-page")[0]?.innerText.slice(0, 500) ?? "" });
  })()`);
  // Expand 文法 and 單字, open a grammar row, add a phrase
  log.modules = await ev(`(async () => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    vis(".vt-goal-mod.is-grammar .vt-goal-mod-head")[0].click(); await wait(300);
    vis(".vt-goal-mod.is-vocab .vt-goal-mod-head")[0].click(); await wait(300);
    vis(".vt-goal-mod.is-grammar .vt-goal-row-head")[0].click(); await wait(300);
    const before = vis(".vt-goal-mod.is-vocab .vt-goal-add").length;
    vis(".vt-goal-mod.is-vocab .vt-goal-add")[0].click();
    await wait(1500);
    const p = app.plugins.plugins["vocab-tracker"];
    const e = p.store.entries.find(x => x.word === "be responsible for");
    return JSON.stringify({
      before, after: vis(".vt-goal-mod.is-vocab .vt-goal-add").length,
      entry: e && { origin: e.origin, liked: e.liked, example: e.example, zh: e.definitionZh },
      det: vis(".vt-goal-mod.is-grammar .vt-goal-det")[0]?.innerText ?? "",
      hl: vis(".vt-goal-hl").length,
      mem: localStorage.getItem("vt-goal-ui:preset:work"),
    });
  })()`);
  await s.cdp.screenshot(screenshotPath("m2-goal.png"));
  // Seed two questions into the goal's lane, then 練還缺的
  log.practice = await ev(`(async () => {
    const p = app.plugins.plugins["vocab-tracker"];
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    const g = p.grammar; await g.ensureLoaded();
    const now = new Date().toISOString();
    const mk = (id, topicId, objectiveId, seq) => g.upsertQuestion({ id, topicId, objectiveId, type: "choice", stem: "Since then, I ____ several projects for the team.", options: ["led", "have led", "lead"], answer: "have led", explanation: "since then 連到現在。", errorTag: "tense-choice", createdAt: now, scenario: { id: "sc-e2e", scene: "更新工作經歷", seq } });
    mk("e2e-q1", "present-perfect-vs-past", "present-link", 1);
    mk("e2e-q2", "relative-clauses-basic", "who-which", 2);
    p.learner.upsertPool([1, 2].map(i => ({ id: "grammar:e2e-q" + i, track: "grammar", questionId: "e2e-q" + i, scenarioId: "sc-e2e", seq: i, lane: "goal:preset:work", addedAt: now, updatedAt: now })));
    const hubBefore = p.learner.pool("grammar").length;
    vis(".vt-goal-actions .vt-learn-btn")[0].click();
    await wait(2500);
    const bar = vis(".vt-pr-goal-bar")[0];
    return JSON.stringify({ hubBefore, filter: p.learner.filter("grammar"), bar: bar?.innerText ?? "", hasFilterBar: vis(".vt-pr-grammar .vt-pr-filter, .vt-pr-grammar .vt-filter-bar").length, options: vis(".vt-pr-grammar .vt-pr-options button").map(b => b.innerText) });
  })()`);
  await s.cdp.screenshot(screenshotPath("m2-practice.png"));
  // Answer both (right, then wrong) and read the round summary
  log.round = await ev(`(async () => {
    const p = app.plugins.plugins["vocab-tracker"];
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    const pick = async (text) => { const b = vis(".vt-pr-grammar .vt-pr-option").find(x => x.querySelector(".vt-pr-option-text")?.textContent.trim() === text); b?.click(); await wait(400); return !!b; };
    const next = async () => { const n = vis(".vt-pr-grammar .vt-pr-next")[0]; n?.click(); await wait(500); return !!n; };
    const r = { a1: await pick("have led") };
    r.n1 = await next();
    r.a2 = await pick("led");
    r.n2 = await next();
    await wait(500);
    r.summary = vis(".vt-pr-goal-summary")[0]?.innerText ?? "";
    r.barDots = vis(".vt-pr-goal-chip").map(c => c.className);
    r.hubAfter = p.learner.pool("grammar").length;
    r.laneLeft = p.learner.pool("grammar", "goal:preset:work").length;
    const evs = p.learner.learnEvents({ track: "grammar" });
    r.lastEvents = evs.slice(-2).map(e => ({ q: e.questionId, result: e.result, qtype: e.qtype }));
    r.errs = window.__errs;
    return JSON.stringify(r);
  })()`);
  await s.cdp.screenshot(screenshotPath("m2-round.png"));
  save();

  const empty = log.empty as { tabs: string[]; text: string };
  expect(empty.tabs).toEqual(["能力模組", "我的目標"]);
  expect(empty.text).toContain("還沒有目標");
  const modal = log.modal as { presets: string[] };
  expect(modal.presets).toHaveLength(9);
  const created = log.created as { goals: string[]; modalOpen: boolean; page: string };
  expect(created.goals).toEqual(["preset:work"]);
  expect(created.modalOpen).toBe(false);
  expect(created.page).toContain("範例成品");
  const mods = log.modules as { before: number; after: number; entry: { origin: string; liked: boolean; example: string }; hl: number };
  expect(mods.after).toBe(mods.before - 1);
  expect(mods.entry).toMatchObject({ origin: "goal:preset:work", liked: true, example: "I was responsible for the company website and two mobile apps." });
  expect(mods.hl).toBeGreaterThan(5);
  const pr = log.practice as { hubBefore: number; filter: { goal: string }; bar: string };
  expect(pr.filter.goal).toBe("preset:work");
  expect(pr.bar).toContain("寫過去的工作經歷");
  const round = log.round as { summary: string; hubAfter: number; laneLeft: number; errs: string[] };
  expect(round.summary).toContain("答對 1 / 2 題");
  expect(round.hubAfter).toBe(pr.hubBefore);
  expect(round.laneLeft).toBe(0);
  expect(round.errs).toEqual([]);
  expect((log.round as { barDots: string[] }).barDots.filter((c) => c.includes("is-learning"))).toHaveLength(2);
});
