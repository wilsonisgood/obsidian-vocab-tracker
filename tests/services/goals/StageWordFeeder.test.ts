import { describe, expect, it, vi } from "vitest";
import { goalOrigin, type GoalRecord } from "../../../src/core/goals/model";
import type { VocabEntry } from "../../../src/core/model/entry";
import type { WordStageState } from "../../../src/core/goals/stages";
import { StageWordFeeder } from "../../../src/services/goals/StageWordFeeder";

const NOW = new Date("2026-12-07T10:00:00");
const words = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

function goal(id: string, ws: string[], over: Record<string, unknown> = {}, started = true): GoalRecord {
  return {
    id,
    stages: [{ id: `${id}-s1`, round: 1, days: 7, startedAt: started ? "2026-12-07T00:00:00" : undefined, practices: [{ kind: "vocab", words: ws }] }],
    ...over,
  } as unknown as GoalRecord;
}

function make(goals: GoalRecord[], opts: { entries?: VocabEntry[]; state?: Record<string, WordStageState>; minutes?: number; fail?: string; care?: import("../../../src/core/model/learner").CareState } = {}) {
  const entries: VocabEntry[] = opts.entries ?? [];
  const addWord = vi.fn(async (w: { word: string; origin: string }) => {
    if (w.word === opts.fail) throw new Error("boom");
    entries.push({ word: w.word, origin: w.origin, createdAt: NOW.toISOString() } as unknown as VocabEntry);
  });
  const feeder = new StageWordFeeder({
    goals: () => goals,
    entries: () => entries,
    wordState: (w) => opts.state?.[w] ?? (entries.some((e) => e.word === w) ? "added" : "none"),
    dailyMinutes: () => opts.minutes ?? 10,
    addWord,
    care: () => opts.care,
    clock: () => NOW,
  });
  return { feeder, addWord, entries };
}

describe("StageWordFeeder", () => {
  it("splits the daily quota evenly (10 min = 5 words, 3 + 2)", async () => {
    const { feeder, addWord } = make([goal("a", words(10, "a")), goal("b", words(10, "b"))]);
    expect((await feeder.run()).added).toBe(5);
    const by = (p: string) => addWord.mock.calls.filter((c) => c[0].word.startsWith(p)).length;
    expect(by("a") + by("b")).toBe(5);
    expect(Math.abs(by("a") - by("b"))).toBe(1);
    expect(addWord.mock.calls[0][0]).toMatchObject({ zh: "", example: "", origin: goalOrigin("a") });
  });

  it("subtracts words already added today and is stable on rerun", async () => {
    const { feeder } = make([goal("a", words(10, "a"))]);
    expect((await feeder.run()).added).toBe(5);
    expect((await feeder.run()).added).toBe(0);
  });

  it("skips paused goals and stages without startedAt", async () => {
    const { feeder, addWord } = make([goal("a", words(5, "a"), { pausedAt: "2026-12-01T00:00:00" }), goal("b", words(5, "b"), {}, false)]);
    expect((await feeder.run()).added).toBe(0);
    expect(addWord).not.toHaveBeenCalled();
  });

  it("does not add known or already-added words", async () => {
    const { feeder, addWord } = make([goal("a", ["k", "x", "y", "z", "w", "v", "u"])], { state: { k: "known", x: "added", y: "studied" } });
    await feeder.run();
    expect(addWord.mock.calls.map((c) => c[0].word)).toEqual(["z", "w", "v", "u"]);
  });

  it("ignores reentrant calls", async () => {
    const { feeder, addWord } = make([goal("a", words(5, "a"))]);
    const [r1, r2] = await Promise.all([feeder.run(), feeder.run()]);
    expect(r2.added).toBe(0);
    expect(r1.added).toBe(5);
    expect(addWord).toHaveBeenCalledTimes(5);
  });

  it("stops the run when addWord fails", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { feeder, addWord } = make([goal("a", ["a0", "a1", "a2", "a3", "a4"]), goal("b", words(5, "b"))], { fail: "a1" });
    expect((await feeder.run()).added).toBe(1);
    expect(addWord.mock.calls.map((c) => c[0].word)).toEqual(["a0", "a1"]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("halves the daily words while the learner agreed to a lighter week", async () => {
    const care = { reduceUntil: "2026-12-12T00:00:00", reduceFactor: 0.5, updatedAt: "2026-12-06T00:00:00" };
    const { feeder } = make([goal("a", words(10, "a"))], { care });
    expect((await feeder.run()).added).toBe(3);
  });

  it("adds nothing during a holiday, and goes back to normal after it", async () => {
    const holiday = { holidayUntil: "2026-12-09T00:00:00", updatedAt: "2026-12-06T00:00:00" };
    expect((await make([goal("a", words(10, "a"))], { care: holiday }).feeder.run()).added).toBe(0);
    const over = { holidayUntil: "2026-12-06T00:00:00", updatedAt: "2026-12-01T00:00:00" };
    expect((await make([goal("a", words(10, "a"))], { care: over }).feeder.run()).added).toBe(5);
  });
});
