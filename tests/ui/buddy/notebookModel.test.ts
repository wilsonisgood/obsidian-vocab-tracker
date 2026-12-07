import { describe, expect, it } from "vitest";
import { buildCards } from "../../../src/core/buddy/cards";
import type { GoalRecord } from "../../../src/core/goals/model";
import type { TopicLogEntry } from "../../../src/core/learner/topicLog";
import { cardIcon, dayRows, groupByGoal, harvestRows, visibleCards, wherePills } from "../../../src/ui/buddy/notebookModel";

const log = (i: number, refs: TopicLogEntry["refs"], topics: string[] = []): TopicLogEntry => ({
  at: new Date(2026, 11, i, 12).toISOString(), threadId: `t${i}`, start: 0, notePath: `d${i}.md`, refs, topics,
});
const goal = (id: string, zh: string, stages: GoalRecord["stages"]): GoalRecord => ({
  id, source: "ai", text: "", title: { en: "", zh }, sample: [], skills: [], createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", stages,
});
const st = (id: string, title: string, extra: object = {}) => ({
  id, round: 1, title, canDo: "", days: 7, practices: [{ kind: "grammar" as const, topicIds: ["tense"] }], ...extra,
});
const REF = [{ kind: "grammar-objective" as const, id: "tense/past" }];

describe("notebookModel", () => {
  const goals = [goal("a", "旅行日記", [st("s1", "打招呼", { startedAt: "x", doneAt: "y" }), st("s2", "我的一天", { startedAt: "x" })]), goal("b", "感謝信", [st("s1", "說謝謝")])];
  const logs = [log(1, REF), log(2, REF, ["usually"]), log(3, REF)];
  const views = buildCards(logs, [], goals, (k) => k);

  it("shared pill appears with two goals, stage titles shown", () => {
    const pills = wherePills(views[0], goals, "共通");
    expect(pills.map((p) => p.text)).toEqual(["旅行日記 · 打招呼", "旅行日記 · 我的一天", "感謝信 · 說謝謝", "共通"]);
    expect(pills.at(-1)?.shared).toBe(true);
    expect(wherePills(views[0], [goals[1]], "共通").some((p) => p.shared)).toBe(false);
  });
  it("groups by goal with newest stage first and the current one marked", () => {
    const g = groupByGoal(views, goals);
    expect(g.map((x) => x.title)).toEqual(["旅行日記", "感謝信"]);
    expect(g[0].stages.map((s) => [s.title, s.current])).toEqual([["我的一天", true], ["打招呼", false]]);
    expect(groupByGoal(views, [{ ...goals[0], deletedAt: "z" }])).toEqual([]);
  });
  it("harvest rows newest first with the topics", () => {
    const rows = harvestRows(views[0], logs);
    expect(rows.map((r) => r.entry.threadId)).toEqual(["t3", "t2", "t1"]);
    expect(rows[1].topics).toBe("usually");
  });
  it("hidden cards are filtered unless asked", () => {
    const hid = [{ ...views[0], hidden: true }];
    expect(visibleCards(hid, false)).toEqual([]);
    expect(visibleCards(hid, true)).toHaveLength(1);
  });
  it("day rows: newest first, today labelled, names + free topics", () => {
    const rows = dayRows(logs, (k) => `名:${k}`, "2026-12-03", "今天");
    expect(rows.map((r) => r.label)).toEqual(["12/3（今天）", "12/2", "12/1"]);
    expect(rows[1].entries[0].text).toBe("名:grammar-objective:tense/past、usually");
  });
  it("icons by kind", () => {
    expect([cardIcon("sense:x"), cardIcon("word:x"), cardIcon("grammar-objective:x"), cardIcon("free:x")]).toEqual(["🌳", "🃏", "🧭", "💭"]);
  });
});
