import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../../perf/support/obsidian"));

import { TypedEmitter } from "../../../src/core/events";
import { setLocale } from "../../../src/core/i18n";
import type { GrammarNote, LearnEvent } from "../../../src/core/model/learner";
import { renderGrammarMap, type GrammarMapDeps } from "../../../src/ui/blocks/grammarMap";
import { installDom, type FakeElement } from "../../perf/support/dom";

// The vocab-grammar block drawn in the fake DOM (規劃書 17 M1): what's on
// screen, and that folding / stages are remembered per note.

const flush = () => new Promise((r) => setTimeout(r, 0));
const NOW = new Date(2026, 11, 6, 21, 30);
let n = 0;
const ev = (minAgo: number, topic: string, result: LearnEvent["result"] = "correct"): LearnEvent => ({
  id: `e${++n}`,
  at: new Date(NOW.getTime() - minAgo * 60_000).toISOString(),
  track: "grammar",
  focus: { kind: "grammar-objective", id: `${topic}/x` },
  result,
});

function make(opts: { events?: LearnEvent[]; note?: GrammarNote; aiReady?: boolean; source?: string; path?: string } = {}) {
  const emitter = new TypedEmitter<Record<string, unknown>>();
  const refresh = vi.fn(async () => {});
  const setGrammarFilter = vi.fn();
  const openPractice = vi.fn();
  const deps: GrammarMapDeps = {
    grammar: {
      ensureLoaded: async () => {},
      attempts: () => [],
      questions: () => [],
      progress: () => undefined,
      events: emitter as never,
    } as never,
    level: () => "",
    openTopic: vi.fn(),
    setGrammarFilter,
    openPractice,
    recent: {
      ensureLoaded: async () => {},
      events: () => opts.events ?? [],
      note: { note: () => opts.note, refresh, isBusy: () => false, failed: () => false },
      aiReady: () => opts.aiReady ?? true,
      onChange: () => () => {},
    },
    now: () => NOW,
  };
  const doc = installDom();
  const el = doc.createElement("div") as unknown as FakeElement;
  let child: { load(): void } | undefined;
  renderGrammarMap(deps, opts.source ?? "", el as unknown as HTMLElement, {
    addChild: (c: { load(): void }) => (child = c),
    sourcePath: opts.path ?? "Grammar.md",
  } as never);
  child!.load();
  return { el, refresh, setGrammarFilter, openPractice };
}

beforeEach(() => {
  installDom();
  window.localStorage.clear();
  setLocale("zh-TW");
});

describe("grammar map block", () => {
  it("no practice: 11 folded route cards, a hint, no Buddy, no 基礎／中級／進階", async () => {
    const { el, refresh } = make();
    await flush();
    expect(el.querySelectorAll(".vt-gr-route")).toHaveLength(11);
    expect(el.querySelectorAll(".vt-gr-route.is-open")).toHaveLength(0);
    expect(el.querySelectorAll(".vt-gr-ring")).toHaveLength(11);
    expect(el.querySelector(".vt-gr-buddy")).toBeNull();
    expect(el.textContent).toContain("還沒有練習紀錄");
    expect(el.textContent).not.toMatch(/基礎|中級|進階/);
    expect(refresh).toHaveBeenCalled();
  });

  it("opens a card in place with the step bar, remembers it, and 練這一關 sets the stage filter", async () => {
    const { el, setGrammarFilter, openPractice } = make();
    await flush();
    const card = () => el.querySelectorAll(".vt-gr-route")[1];
    (card().querySelector(".vt-gr-route-head") as FakeElement).click();
    expect(card().classList.contains("is-open")).toBe(true);
    expect(card().querySelectorAll(".vt-gr-step")).toHaveLength(5);
    expect(card().textContent).toContain("建議從這裡開始");
    (card().querySelectorAll(".vt-gr-step")[2] as FakeElement).click();
    expect(card().textContent).toContain("學完你能：談人生經驗");
    expect(JSON.parse(window.localStorage.getItem("vt-gr-routes:Grammar.md")!)).toEqual({ open: ["time"], stage: { time: 2 }, recentOpen: false });
    (card().querySelector(".vt-gr-btn-row button") as FakeElement).click();
    expect(setGrammarFilter).toHaveBeenCalledWith({ stages: [], topics: [], routes: ["time"], steps: ["time/3"] });
    expect(openPractice).toHaveBeenCalledWith("grammar");

    // a re-render (another block in the same note) reads the same memory
    const again = make();
    await flush();
    expect(again.el.querySelectorAll(".vt-gr-route.is-open")).toHaveLength(1);
  });

  it("route: opens that card the first time; legacy stage: still renders", async () => {
    const a = make({ source: "route: cond", path: "A.md" });
    await flush();
    const open = a.el.querySelectorAll(".vt-gr-route.is-open");
    expect(open).toHaveLength(1);
    expect(open[0].textContent).toContain("條件與假設");
    const b = make({ source: "stage: 2", path: "B.md" });
    await flush();
    expect(b.el.querySelectorAll(".vt-gr-route.is-open").length).toBeGreaterThan(1);
  });

  it("recent practice: folded summary, expands to 3 sessions with the two buttons", async () => {
    const events = [ev(10, "present-perfect-intro"), ev(9, "present-perfect-intro", "wrong"), ev(100, "passive-basic"), ev(300, "be-verb"), ev(600, "be-verb")];
    const { el, setGrammarFilter } = make({
      events,
      note: { text: "你最近很努力。", basedOn: events[0].at, at: NOW.toISOString(), day: "2026-12-06", count: 1 },
    });
    await flush();
    expect(el.querySelector(".vt-gr-buddy")!.textContent).toContain("你最近很努力。");
    expect(el.querySelector(".vt-gr-recent-head")!.textContent).toContain("最近 3 次 · 4 題 · 答對 3 題");
    expect(el.querySelector(".vt-gr-recent-row")).toBeNull();
    (el.querySelector(".vt-gr-recent-head") as FakeElement).click();
    expect(el.querySelectorAll(".vt-gr-recent-row")).toHaveLength(3);
    expect(el.textContent).not.toContain("和夥伴聊聊");
    const btns = el.querySelectorAll(".vt-gr-recent .vt-gr-btn-row button");
    expect(btns).toHaveLength(1); // nothing due → no review button
    (btns[0] as FakeElement).click();
    expect(setGrammarFilter).toHaveBeenCalledWith({ stages: [], topics: ["present-perfect-intro"], routes: ["time"] });
  });

  it("AI off: the list still shows, Buddy's spot explains", async () => {
    const { el } = make({ events: [ev(5, "be-verb")], aiReady: false });
    await flush();
    expect(el.querySelector(".vt-gr-recent")).not.toBeNull();
    expect(el.textContent).toContain("開啟 AI 後，Buddy 會在這裡");
  });
});
