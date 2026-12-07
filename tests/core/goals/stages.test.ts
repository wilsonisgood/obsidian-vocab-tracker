import { describe, expect, it } from "vitest";
import type { GoalRecord, GoalStage } from "../../../src/core/goals/model";
import { goalOrigin } from "../../../src/core/goals/model";
import {
  MAX_ACTIVE_STAGED, activeStagedGoals, addedTodayFor, canActivate, currentRound, currentStage, goalTopicIds, newWordsPerDay,
  pickStageWords, roundDone, splitQuota, stageDay, stageLength, stageProgress, workDone, type StageProviders,
} from "../../../src/core/goals/stages";
import type { VocabEntry } from "../../../src/core/model/entry";

const st = (id: string, round: number, extra: Partial<GoalStage> = {}): GoalStage => ({ id, round, title: id, canDo: "", days: 7, practices: [], ...extra });
const goal = (id: string, extra: Partial<GoalRecord> = {}): GoalRecord => ({
  id, source: "ai", text: id, title: { en: id, zh: id }, sample: [], skills: [], createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...extra,
});
const staged = (id: string, extra: Partial<GoalRecord> = {}) => goal(id, { stages: [st("r1s1", 1)], ...extra });

describe("stages", () => {
  it("finds the current stage and round", () => {
    const g = goal("a", { stages: [st("r1s1", 1, { doneAt: "2026-12-02T00:00:00Z" }), st("r1s2", 1), st("r2s1", 2)] });
    expect(currentStage(g)!.id).toBe("r1s2");
    expect(currentRound(g)).toBe(1);
    expect(roundDone(g)).toBe(false);
    const all = goal("a", { stages: [st("r1s1", 1, { doneAt: "x" }), st("r2s1", 2, { doneAt: "x" })] });
    expect(currentStage(all)).toBeUndefined();
    expect(currentRound(all)).toBe(2);
    expect(roundDone(all)).toBe(true);
    expect(roundDone(goal("b"))).toBe(false);
  });

  it("caps active staged goals at three; paused/done/deleted don't count", () => {
    const goals = [staged("a"), staged("b"), staged("c"), staged("p", { pausedAt: "2026-12-01T00:00:00Z" }), goal("old")];
    expect(activeStagedGoals(goals).map((g) => g.id)).toEqual(["a", "b", "c"]);
    expect(MAX_ACTIVE_STAGED).toBe(3);
    expect(canActivate(goals, "d")).toBe(false);
    expect(canActivate(goals, "a")).toBe(true);
    expect(canActivate(goals.slice(1), "d")).toBe(true);
    expect(canActivate([...goals.slice(0, 2), staged("x", { deletedAt: "2026-12-01T00:00:00Z" })], "d")).toBe(true);
  });

  const p: StageProviders = {
    grammar: { status: (s: { topicId: string }) => (s.topicId === "g1" ? "mastered" : "new") } as unknown as StageProviders["grammar"],
    wordState: (w) => ({ a: "known", b: "studied", c: "added" } as Record<string, "known" | "studied" | "added">)[w] ?? "none",
    senseState: (id) => (id === "s1" ? "mastered" : "learning"),
  };

  it("computes progress for all four practice kinds", () => {
    const stage = st("r1s1", 1, {
      startedAt: "2026-12-01T00:00:00.000Z",
      practices: [
        { kind: "vocab", words: ["a", "b", "c", "d"] },
        { kind: "poly", senseIds: ["s1", "s2"] },
        { kind: "grammar", topicIds: ["g1", "g2"] },
        { kind: "work", prompt: "寫" },
      ],
    });
    const g = goal("a", { stages: [stage], writings: [{ notePath: "n", at: "2026-12-03T00:00:00.000Z" }] });
    const r = stageProgress(g, stage, p);
    expect(r.items.map((i) => [i.kind, i.done, i.total])).toEqual([["vocab", 2, 4], ["poly", 1, 2], ["grammar", 1, 2], ["work", 1, 1]]);
    expect(r.ratio).toBeCloseTo((0.5 + 0.5 + 0.5 + 1) / 4);
    expect(stageProgress(goal("b"), { ...stage, practices: [] }, p).ratio).toBe(0);
  });

  it("work counts only writings since the stage started", () => {
    const g = goal("a", { writings: [{ notePath: "n", at: "2026-12-01T00:00:00.000Z" }] });
    expect(workDone(g, { startedAt: "2026-12-02T00:00:00.000Z" })).toBe(false);
    expect(workDone(g, { startedAt: "2026-12-01T00:00:00.000Z" })).toBe(true);
    expect(workDone(g, {})).toBe(false);
  });

  it("counts stage days and length", () => {
    const s = st("r1s1", 1, { startedAt: new Date(2026, 11, 1, 23, 0).toISOString(), extraDays: 3 });
    expect(stageDay(s, new Date(2026, 11, 1, 23, 30))).toBe(1);
    expect(stageDay(s, new Date(2026, 11, 3, 1, 0))).toBe(3);
    expect(stageDay(st("x", 1), new Date())).toBe(1);
    expect(stageLength(s)).toBe(10);
    expect(stageLength(st("x", 1))).toBe(7);
  });

  it("maps minutes to new words per day", () => {
    expect([10, 15, 20].map(newWordsPerDay)).toEqual([5, 8, 12]);
    expect(newWordsPerDay(1)).toBe(3);
    expect(newWordsPerDay(60)).toBe(20);
    expect(newWordsPerDay(30)).toBe(17);
  });

  it("splits the quota evenly or by share, summing to the total", () => {
    const even = splitQuota(8, [goal("a"), goal("b"), goal("c")]);
    expect([...even.values()].reduce((x, y) => x + y, 0)).toBe(8);
    expect([...even.values()].sort()).toEqual([2, 3, 3]);
    const by = splitQuota(10, [goal("a", { share: 70 }), goal("b", { share: 30 })]);
    expect([by.get("a"), by.get("b")]).toEqual([7, 3]);
    const mixed = splitQuota(9, [goal("a", { share: 50 }), goal("b")]);
    expect([...mixed.values()].reduce((x, y) => x + y, 0)).toBe(9);
    expect(splitQuota(5, []).size).toBe(0);
  });

  it("counts words a goal added today (local day)", () => {
    const now = new Date(2026, 11, 7, 15, 0);
    const e = (origin: string, at: Date) => ({ id: origin + at.getTime(), word: "x", origin, createdAt: at.toISOString() }) as unknown as VocabEntry;
    const list = [
      e(goalOrigin("a"), new Date(2026, 11, 7, 0, 5)),
      e(goalOrigin("a"), new Date(2026, 11, 6, 23, 55)),
      e(goalOrigin("b"), new Date(2026, 11, 7, 9, 0)),
      e("wordlist", new Date(2026, 11, 7, 9, 0)),
    ];
    expect(addedTodayFor("a", list, now)).toBe(1);
    expect(addedTodayFor("zzz", list, now)).toBe(0);
  });

  it("picks words not yet in the list, in order, up to the cap", () => {
    const stage = st("r1s1", 1, { practices: [{ kind: "vocab", words: ["a", "d", "c", "e", "f"] }, { kind: "grammar", topicIds: ["g"] }] });
    expect(pickStageWords(stage, p.wordState, 2)).toEqual(["d", "e"]);
    expect(pickStageWords(stage, p.wordState, 9)).toEqual(["d", "e", "f"]);
    expect(pickStageWords(stage, p.wordState, 0)).toEqual([]);
  });

  it("goalTopicIds: staged = current stage's grammar; otherwise the old skills", () => {
    const g = goal("a", {
      skills: [{ kind: "grammar", topicId: "old1", why: "", level: "base" }, { kind: "grammar", topicId: "old2", why: "", level: "rich", excluded: true }, { kind: "vocab", text: "x", zh: "", example: "" }],
    });
    expect(goalTopicIds(g)).toEqual(["old1"]);
    const s = { ...g, stages: [st("r1s1", 1, { doneAt: "x", practices: [{ kind: "grammar", topicIds: ["done"] }] }), st("r1s2", 1, { practices: [{ kind: "grammar", topicIds: ["n1", "n2"] }, { kind: "grammar", topicIds: ["n1"] }] })] };
    expect(goalTopicIds(s)).toEqual(["n1", "n2"]);
  });
});
