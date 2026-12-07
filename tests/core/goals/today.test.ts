import { describe, expect, it } from "vitest";
import type { GoalRecord, GoalStage } from "../../../src/core/goals/model";
import { actualDailyMinutes, minutesReminder, todayThings, type TodayProviders } from "../../../src/core/goals/today";
import type { LearnEvent } from "../../../src/core/model/learner";

const st = (extra: Partial<GoalStage> = {}): GoalStage => ({ id: "r1s1", round: 1, title: "s", canDo: "", days: 7, practices: [{ kind: "grammar", topicIds: ["t1"] } as never], ...extra });
const goal = (id: string, extra: Partial<GoalRecord> = {}): GoalRecord => ({
  id, source: "ai", text: id, title: { en: id, zh: id }, sample: [], skills: [], createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", stages: [st()], ...extra,
});
const prov = (o: Partial<TodayProviders> = {}): TodayProviders => ({
  dueCards: () => 0, addedToday: () => [], wordState: () => "added", grammarAnsweredToday: () => 0, ...o,
});

describe("todayThings", () => {
  it("only reviews without an active staged goal", () => {
    const r = todayThings([], prov({ dueCards: () => 5 }));
    expect(r.map((i) => i.kind)).toEqual(["review"]);
    expect(r[0].done).toBe(false);
    expect(todayThings([goal("a", { pausedAt: "x" })], prov()).map((i) => i.kind)).toEqual(["review"]);
  });
  it("review is done when nothing is due", () => {
    expect(todayThings([], prov({ dueCards: () => 0 }))[0].done).toBe(true);
  });
  it("new words are done only when all are studied", () => {
    const g = [goal("a")];
    const mk = (state: (w: string) => "studied" | "added") => todayThings(g, prov({ addedToday: () => ["x", "y"], wordState: state })).find((i) => i.kind === "newWords")!;
    expect(mk(() => "studied").done).toBe(true);
    expect(mk((w) => (w === "x" ? "studied" : "added")).done).toBe(false);
    expect(todayThings(g, prov()).some((i) => i.kind === "newWords")).toBe(false);
  });
  it("grammar is done at 3 answers today", () => {
    const g = [goal("a")];
    const f = (n: number) => todayThings(g, prov({ grammarAnsweredToday: () => n })).find((i) => i.kind === "grammar")!;
    expect(f(2).done).toBe(false);
    expect(f(3).done).toBe(true);
    expect(f(3).go).toBe("goal:a");
  });
});

const ev = (at: string, ms?: number): LearnEvent => ({ id: at, at, track: "grammar", focus: { kind: "word", id: "x" }, result: "correct", ...(ms !== undefined ? { ms } : {}) });
const now = new Date("2026-12-07T12:00:00");

describe("actualDailyMinutes", () => {
  it("is null under 3 days of answers", () => {
    expect(actualDailyMinutes([ev("2026-12-06T10:00:00", 60000), ev("2026-12-05T10:00:00", 60000)], now)).toBeNull();
    expect(actualDailyMinutes([], now)).toBeNull();
  });
  it("averages per-day sums", () => {
    const events = [ev("2026-12-06T10:00:00", 120000), ev("2026-12-06T11:00:00", 60000), ev("2026-12-05T10:00:00", 180000), ev("2026-12-04T10:00:00", 240000)];
    expect(actualDailyMinutes(events, now)).toBeCloseTo(3.33, 1 );
  });
  it("ignores events older than the window", () => {
    const events = [ev("2026-12-06T10:00:00", 60000), ev("2026-12-05T10:00:00", 60000), ev("2026-11-01T10:00:00", 60000)];
    expect(actualDailyMinutes(events, now)).toBeNull();
  });
});

describe("minutesReminder", () => {
  it("nudges at a gap of 5 or more", () => {
    expect(minutesReminder(10, null)).toBeNull();
    expect(minutesReminder(10, 14.9)).toBeNull();
    expect(minutesReminder(10, 15)).toBe("more");
    expect(minutesReminder(10, 5)).toBe("less");
    expect(minutesReminder(10, 5.1)).toBeNull();
  });
});
