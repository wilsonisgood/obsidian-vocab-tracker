import { beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../../../src/core/i18n";
import type { GoalRecord, GoalStage } from "../../../src/core/goals/model";
import type { StageProviders } from "../../../src/core/goals/stages";
import { buildStageView, dayText } from "../../../src/ui/goals/stageView";

const stage = (id: string, o: Partial<GoalStage> = {}): GoalStage => ({
  id,
  round: 1,
  title: `標題 ${id}`,
  canDo: "說早上做了什麼",
  days: 7,
  practices: [{ kind: "vocab", words: ["a", "b", "c", "d", "e"] }],
  ...o,
});
const goal = (stages?: GoalStage[], o: Partial<GoalRecord> = {}): GoalRecord =>
  ({ id: "g", source: "ai", text: "t", title: { en: "", zh: "" }, sample: [], skills: [], createdAt: "", updatedAt: "", stages, ...o }) as GoalRecord;
const prov = (studied: string[] = [], mastered: string[] = []): StageProviders => ({
  grammar: {
    kind: "grammar",
    status: (s: { topicId: string }) => (mastered.includes(s.topicId) ? "mastered" : "new"),
    label: (s: { topicId: string }) => `文法 ${s.topicId}`,
  } as unknown as StageProviders["grammar"],
  wordState: (w) => (studied.includes(w) ? "studied" : "none"),
  senseState: (id) => (mastered.includes(id) ? "mastered" : "new"),
});
const now = new Date(2026, 11, 7, 12);
const started = new Date(2026, 11, 5, 9).toISOString();

describe("stage view", () => {
  beforeEach(() => setLocale("zh-TW"));
  it("is null without stages", () => {
    expect(buildStageView(goal(), prov(), now)).toBeNull();
    expect(buildStageView(goal([]), prov(), now)).toBeNull();
  });

  it("marks done / current / future; only current has a day text", () => {
    const g = goal([stage("r1s1", { doneAt: started }), stage("r1s2", { startedAt: started }), stage("r1s3")]);
    const v = buildStageView(g, prov(), now)!;
    expect(v.stages.map((s) => s.state)).toEqual(["done", "current", "future"]);
    expect(v.currentId).toBe("r1s2");
    expect(v.stages.map((s) => s.dayText)).toEqual([undefined, "第 3 天 / 約 7 天", undefined]);
    expect(v.roundDone).toBe(false);
  });

  it("allows completing at 80%, not below; extending lengthens the day text", () => {
    const g = goal([stage("r1s1", { startedAt: started, extraDays: 2 })]);
    expect(buildStageView(g, prov(["a", "b", "c"]), now)!.stages[0].canComplete).toBe(false);
    const v = buildStageView(g, prov(["a", "b", "c", "d"]), now)!;
    expect(v.stages[0].canComplete).toBe(true);
    expect(v.stages[0].dayText).toBe("第 3 天 / 約 9 天");
    expect(dayText(stage("x", { extraDays: 2 }), now)).toBe("第 1 天 / 約 9 天");
  });

  it("a future stage can't be completed even if its progress is high", () => {
    const g = goal([stage("r1s1", { startedAt: started }), stage("r1s2")]);
    expect(buildStageView(g, prov(["a", "b", "c", "d", "e"]), now)!.stages[1].canComplete).toBe(false);
  });

  it("roundDone when every stage is done", () => {
    const g = goal([stage("r1s1", { doneAt: started }), stage("r1s2", { doneAt: started, round: 1 })]);
    const v = buildStageView(g, prov(), now)!;
    expect(v.roundDone).toBe(true);
    expect(v.currentId).toBeUndefined();
    expect(v.round).toBe(1);
  });

  it("labels and numbers the four practice kinds", () => {
    const g = goal(
      [
        stage("r1s1", {
          startedAt: started,
          practices: [
            { kind: "vocab", words: ["a", "b", "c", "d", "e"] },
            { kind: "poly", senseIds: ["get.obtain", "get.buy"] },
            { kind: "grammar", topicIds: ["past-simple", "x"] },
            { kind: "work", prompt: "寫一段我的一天" },
          ],
        }),
      ],
      { writings: [{ notePath: "n", at: new Date(2026, 11, 6).toISOString() }] }
    );
    const p = buildStageView(g, prov(["a"], ["get.buy", "past-simple"]), now)!.stages[0].practices;
    expect(p.map((x) => [x.kind, x.done, x.total])).toEqual([["vocab", 1, 5], ["poly", 1, 2], ["grammar", 1, 2], ["work", 1, 1]]);
    expect(p[0].label).toBe("單字：a、b、c、d…");
    expect(p[1].label).toContain("get（得到）");
    expect(p[1].senseIds).toEqual(["get.obtain", "get.buy"]);
    expect(p[2].label).toBe("文法：文法 past-simple、文法 x");
    expect(p[3].label).toBe("作品：寫一段我的一天");
    expect(p[0].ratio).toBeCloseTo(0.2);
  });

  it("reports paused", () => {
    expect(buildStageView(goal([stage("r1s1")], { pausedAt: started }), prov(), now)!.paused).toBe(true);
  });

  it("carries the recap of a done stage, and recapping only while it is being written", () => {
    const g = goal([stage("r1s1", { doneAt: started, recap: "這週很穩" }), stage("r1s2", { doneAt: started }), stage("r1s3", { startedAt: started })]);
    const v = buildStageView(g, prov(), now, (id) => id === "r1s2" || id === "r1s3")!;
    expect(v.stages.map((s) => s.recap)).toEqual(["這週很穩", undefined, undefined]);
    expect(v.stages.map((s) => s.recapping)).toEqual([false, true, false]);
    expect(buildStageView(g, prov(), now)!.stages.every((s) => !s.recapping)).toBe(true);
  });
});
