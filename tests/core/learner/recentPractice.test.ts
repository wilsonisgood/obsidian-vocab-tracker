import { describe, expect, it } from "vitest";
import { lastGrammarAnswerAt, recentSessions, sessionTotals, SESSION_GAP_MS } from "../../../src/core/learner/recentPractice";
import type { LearnEvent, LearnResult } from "../../../src/core/model/learner";

let n = 0;
const base = Date.UTC(2026, 11, 1, 12, 0);
const ev = (min: number, topic: string, result: LearnResult = "correct", extra: Partial<LearnEvent> = {}): LearnEvent => ({
  id: `e${++n}`,
  at: new Date(base + min * 60_000).toISOString(),
  track: "grammar",
  focus: { kind: "grammar-objective", id: `${topic}/x` },
  result,
  ...extra,
});

describe("recentSessions", () => {
  it("splits on gaps over 30 minutes, newest first, at most 3", () => {
    const events = [
      ev(0, "a"), ev(10, "a", "wrong", { given: "built", errorTag: "voice", questionId: "q1" }), ev(39, "b"), // gap 29 → same
      ev(80, "c"), // gap 41 → new
      ev(200, "d"), ev(300, "e", "hinted"), ev(301, "e"),
    ];
    const s = recentSessions(events);
    expect(s).toHaveLength(3);
    expect(s[0].topics).toEqual([{ topicId: "e", answered: 2, correct: 2 }]);
    expect(s[1].topics.map((x) => x.topicId)).toEqual(["d"]);
    expect(s[2].topics.map((x) => x.topicId)).toEqual(["c"]);
    const all = recentSessions(events, 10);
    expect(all).toHaveLength(4);
    expect(all[3]).toMatchObject({ answered: 3, correct: 2, wrong: [{ topicId: "a", given: "built", errorTag: "voice", questionId: "q1" }] });
    expect(all[3].topics).toEqual([{ topicId: "a", answered: 2, correct: 1 }, { topicId: "b", answered: 1, correct: 1 }]);
    expect(sessionTotals(s)).toEqual({ answered: 4, correct: 4 });
  });

  it("exactly 30 minutes apart is still one session; skips, 👎 and other tracks aren't answers", () => {
    const events = [
      ev(0, "a"),
      ev(SESSION_GAP_MS / 60_000, "a"),
      ev(40, "a", "skipped"),
      ev(41, "a", "retired"),
      { ...ev(42, "a"), track: "vocab" as const, focus: { kind: "word" as const, id: "w" } },
    ];
    const s = recentSessions(events);
    expect(s).toHaveLength(1);
    expect(s[0].answered).toBe(2);
    expect(lastGrammarAnswerAt(events)).toBe(events[1].at);
    expect(lastGrammarAnswerAt([])).toBeUndefined();
    expect(recentSessions([])).toEqual([]);
  });
});
