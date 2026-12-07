import { describe, expect, it } from "vitest";
import { goalsContextText } from "../../../src/core/buddy/goalsContext";
import type { GoalRecord, GoalStage } from "../../../src/core/goals/model";
import type { TodayItem } from "../../../src/core/goals/today";

const NOW = new Date(2026, 11, 8, 12);

function stage(over: Partial<GoalStage> = {}): GoalStage {
  return {
    id: "r1s1", round: 1, title: "過去式說經歷", canDo: "說出昨天做了什麼", days: 7,
    practices: [
      { kind: "vocab", words: ["a", "b"] },
      { kind: "grammar", topicIds: ["t1", "t2"] },
      { kind: "poly", senseIds: ["s1"] },
      { kind: "work" },
    ] as GoalStage["practices"],
    startedAt: new Date(2026, 11, 6).toISOString(),
    ...over,
  };
}

function goal(id: string, over: Partial<GoalRecord> = {}): GoalRecord {
  return { id, source: "custom", text: id, title: { en: id, zh: id }, sample: [], skills: [], createdAt: "", updatedAt: "", ...over } as GoalRecord;
}

const progress = () => ({
  items: [
    { kind: "vocab" as const, done: 1, total: 2 },
    { kind: "grammar" as const, done: 1, total: 2 },
    { kind: "poly" as const, done: 0, total: 1 },
    { kind: "work" as const, done: 0, total: 1 },
  ],
  ratio: 0.3,
});
const today: TodayItem[] = [
  { kind: "review", n: 12, done: false, go: "" },
  { kind: "newWords", n: 5, done: true, go: "" },
  { kind: "grammar", n: 3, done: false, go: "" },
];
const run = (goals: GoalRecord[], t: TodayItem[] = today) =>
  goalsContextText({ goals, now: NOW, progress, topicTitle: (id) => ({ t1: "過去簡單式", t2: "不規則動詞" })[id], today: t });

describe("goalsContextText", () => {
  it("says so when there are no goals", () => {
    expect(run([])).toBe("【目前的目標】\n還沒有訂目標");
    expect(run([goal("x", { doneAt: "d" }), goal("y", { deletedAt: "d" })])).toContain("還沒有訂目標");
  });
  it("describes an active goal with progress, topic names and today", () => {
    const out = run([goal("感謝信", { stages: [stage(), stage({ id: "r1s2" })] })]);
    expect(out).toContain("- 感謝信（進行中）：第 1 階段／共 2 階段「過去式說經歷」，做完能：說出昨天做了什麼；第 3 天／共 7 天");
    expect(out).toContain("單字 1/2、文法主題 1/2（過去簡單式、不規則動詞）、多義字 0/1、作品：還沒寫");
    expect(out).toContain("今天 3 件事：複習 12 張（還沒）、今天的 5 個新字（完成）、文法 3 題（還沒）");
  });
  it("lists unstaged and paused goals by name and status only", () => {
    const out = run([goal("旅行日記"), goal("暫停的", { stages: [stage()], pausedAt: "d" })]);
    expect(out).toContain("- 旅行日記（還沒排階段）");
    expect(out).toContain("- 暫停的（暫停中）");
    expect(out).not.toContain("進度");
    expect(out).not.toContain("今天 3 件事");
  });
  it("leaves out finished and deleted goals", () => {
    const out = run([goal("完成的", { doneAt: "d", stages: [stage()] }), goal("刪掉的", { deletedAt: "d" }), goal("留著")]);
    expect(out).not.toContain("完成的");
    expect(out).not.toContain("刪掉的");
    expect(out).toContain("留著");
  });
  it("lists at most 3 active goals", () => {
    const out = run(["a", "b", "c", "d"].map((id) => goal(id, { stages: [stage()] })));
    expect(out.match(/（進行中）/g)).toHaveLength(3);
    expect(out).not.toContain("- d");
  });
});
