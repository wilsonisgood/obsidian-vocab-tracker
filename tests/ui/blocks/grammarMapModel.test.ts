import { beforeEach, describe, expect, it } from "vitest";
import { topicById } from "../../../src/core/grammar/catalog";
import { ROUTES, routeById, routeTopicIds } from "../../../src/core/grammar/routes";
import { setLocale, t } from "../../../src/core/i18n";
import type { GrammarTopicStatus } from "../../../src/core/model/grammar";
import {
  initialMemory,
  memoryKey,
  parseMapParams,
  parseRouteMemory,
  recommendedStage,
  ringDash,
  routeCards,
  sessionWhen,
  shownStage,
  stageOfDifficulty,
  stageState,
} from "../../../src/ui/blocks/grammarMapModel";

beforeEach(() => setLocale("zh-TW"));

const diff = (id: string) => topicById(id)!.difficulty;
const statusMap = (m: Record<string, GrammarTopicStatus>) => (id: string): GrammarTopicStatus => m[id] ?? "new";

describe("parseMapParams", () => {
  it("reads route (id or name) and the legacy stage", () => {
    expect(parseMapParams("route: time")).toEqual({ route: "time" });
    expect(parseMapParams("route: 條件與假設")).toEqual({ route: "cond" });
    expect(parseMapParams("route: nope")).toEqual({});
    expect(parseMapParams("stage: 2")).toEqual({ stage: 2 });
    expect(parseMapParams("stage: 進階")).toEqual({ stage: 3 });
    expect(parseMapParams("stage: 7")).toEqual({});
    expect(parseMapParams("")).toEqual({});
    expect([1, 3, 4, 6, 7, 9].map(stageOfDifficulty)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});

describe("memory", () => {
  it("keys by note path and survives junk", () => {
    expect(memoryKey("Grammar.md")).toBe("vt-gr-routes:Grammar.md");
    expect(parseRouteMemory(null)).toBeNull();
    expect(parseRouteMemory("{")).toBeNull();
    expect(parseRouteMemory("[]")).toBeNull();
    expect(parseRouteMemory(JSON.stringify({ open: ["time", "nope", "time"], stage: { time: 2, cond: 9, nope: 0 }, recentOpen: true }))).toEqual({
      open: ["time"],
      stage: { time: 2 },
      recentOpen: true,
    });
  });

  it("starts all folded; route: opens one, legacy stage: opens the routes with that band", () => {
    expect(initialMemory({}, diff)).toEqual({ open: [], stage: {}, recentOpen: false });
    expect(initialMemory({ route: "time" }, diff).open).toEqual(["time"]);
    const adv = initialMemory({ stage: 3 }, diff).open;
    expect(adv.length).toBeGreaterThan(0);
    for (const id of adv) expect(routeTopicIds(routeById(id)!).some((x) => diff(x) >= 7)).toBe(true);
    expect(adv).not.toContain("intro");
  });
});

describe("route cards", () => {
  const time = routeById("time")!;

  it("counts mastered over main + shared topics, one card per route", () => {
    const cards = routeCards(statusMap({ "present-simple": "mastered", "prepositions-time-place": "mastered" }), "");
    expect(cards).toHaveLength(11);
    const c = cards.find((x) => x.route.id === "time")!;
    expect(c.total).toBe(routeTopicIds(time).length);
    expect(c.mastered).toBe(2);
    expect(c.practised).toBe(0);
    const p = routeCards(statusMap({ "past-simple": "learning", "used-to-past-habit": "due", "present-simple": "mastered" }), "").find((x) => x.route.id === "time")!;
    expect([p.mastered, p.practised]).toEqual([1, 2]);
    // shared node counts on both routes
    expect(cards.find((x) => x.route.id === "place")!.mastered).toBe(1);
  });

  it("stage state: full / part / none", () => {
    const s = time.stages[1];
    const all = Object.fromEntries(s.topicIds.map((id) => [id, "mastered" as const]));
    expect(stageState(s, statusMap(all))).toBe("full");
    expect(stageState(s, statusMap({ [s.topicIds[0]]: "due" }))).toBe("part");
    expect(stageState(s, statusMap({}))).toBe("none");
  });

  it("recommends the first stage with new/learning topics at the learner's level; due doesn't count", () => {
    expect(recommendedStage(time, statusMap({}), "")).toBe(0);
    // B1 starts at difficulty 4: ③ has present-perfect-vs-past (4)
    expect(recommendedStage(time, statusMap({}), "B1")).toBe(2);
    const done = Object.fromEntries(routeTopicIds(time).map((id) => [id, "mastered" as const]));
    expect(recommendedStage(time, statusMap(done), "")).toBeUndefined();
    const due = Object.fromEntries(routeTopicIds(time).map((id) => [id, "due" as const]));
    expect(recommendedStage(time, statusMap(due), "")).toBeUndefined();
    // stage ① all due → ② is suggested
    const firstDue = { ...Object.fromEntries([...time.stages[0].topicIds, ...(time.stages[0].shared ?? [])].map((id) => [id, "due" as const])) };
    expect(recommendedStage(time, statusMap(firstDue), "")).toBe(1);
  });

  it("an open card shows the remembered stage, else the recommended one", () => {
    const card = routeCards(statusMap({}), "B1").find((x) => x.route.id === "time")!;
    expect(shownStage(card, { open: ["time"], stage: {}, recentOpen: false })).toBe(2);
    expect(shownStage(card, { open: ["time"], stage: { time: 4 }, recentOpen: false })).toBe(4);
  });

  it("ring dash", () => {
    expect(ringDash(0, 10)).toBe(`0.0 ${(2 * Math.PI * 15.5).toFixed(1)}`);
    expect(ringDash(5, 0)).toMatch(/^0\.0 /);
    expect(ringDash(10, 10).split(" ")[0]).toBe((2 * Math.PI * 15.5).toFixed(1));
  });

  it("every route has a card in catalog order", () => {
    expect(routeCards(statusMap({}), "").map((c) => c.route.id)).toEqual(ROUTES.map((r) => r.id));
  });
});

describe("strings", () => {
  it("dates the sessions in local time", () => {
    const now = new Date(2026, 11, 6, 22, 0);
    expect(sessionWhen(new Date(2026, 11, 6, 21, 10).toISOString(), now)).toBe("今天 21:10");
    expect(sessionWhen(new Date(2026, 11, 5, 22, 30).toISOString(), now)).toBe("昨天 22:30");
    expect(sessionWhen(new Date(2026, 11, 3, 9, 5).toISOString(), now)).toBe("12/3（四）");
    setLocale("en");
    expect(sessionWhen(new Date(2026, 11, 3, 9, 5).toISOString(), now)).toBe("12/3 (Thu)");
  });

  it("fills params in both languages", () => {
    expect(t("grammar.map.recent.summary", { n: 3, q: 30, c: 22 })).toBe("最近 3 次 · 30 題 · 答對 22 題");
    setLocale("en");
    expect(t("grammar.map.mistakes", { n: 12 })).toBe("Mistakes (12)");
  });
});
