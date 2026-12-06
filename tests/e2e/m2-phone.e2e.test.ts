// 規劃書 17 M2 on a phone (Obsidian's mobile emulation): the new-goal modal
// comes up from the bottom; the goal page is one column.
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { screenshotPath } from "./lib/launcher";
import { endSession, startSession, type E2eSession } from "./lib/setup";

let s: E2eSession;
beforeAll(async () => { s = await startSession(9383); }, 150000);
afterAll(async () => { await endSession(s); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

it("phone layout", async () => {
  const how = String(await s.cdp.evaluate(`(() => { try { const w = require("@electron/remote").getCurrentWindow(); w.setSize(400, 860); return "remote"; } catch (e) { try { const w = require("electron").remote.getCurrentWindow(); w.setSize(400, 860); return "electron.remote"; } catch (e2) { return "none: " + e2.message; } } })()`));
  await wait(1000);
  await s.cdp.evaluate(`(async () => { app.emulateMobile(true); return 1; })()`);
  await wait(4000);
  const out = JSON.parse(String(await s.cdp.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const p = app.plugins.plugins["vocab-tracker"];
    p.goals.createPreset("trip");
    await p.openGoal("preset:trip");
    await wait(2000);
    const vis = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height);
    const page = vis(".vt-goal-page")[0];
    const overflow = page ? [...page.querySelectorAll("*")].filter(e => e.getBoundingClientRect().right > page.getBoundingClientRect().right + 1).map(e => e.className).slice(0, 5) : ["no page"];
    vis(".vt-goal-pill.is-add")[0]?.click();
    await wait(800);
    const m = vis(".modal.vt-goal-modal")[0];
    const r = m?.getBoundingClientRect();
    return JSON.stringify({ phone: document.body.classList.contains("is-phone"), mobile: document.body.classList.contains("is-mobile"), overflow, modal: r && { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, w: Math.round(r.width), iw: innerWidth } });
  })()`)));
  await s.cdp.screenshot(screenshotPath("m2-phone.png"));
  writeFileSync(screenshotPath("m2-phone.json"), JSON.stringify({ how, ...out }));
  await s.cdp.evaluate(`(async () => { app.emulateMobile(false); return 1; })()`);
  expect(out.overflow).toEqual([]);
  expect(out.phone).toBe(true);
  expect(out.modal.bottom).toBe(out.modal.h);
  expect(out.modal.w).toBe(out.modal.iw);
});
