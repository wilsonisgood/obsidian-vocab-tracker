import { describe, expect, it } from "vitest";
import { grammarGoalProvider } from "../../../src/core/grammar/goalProvider";
import { presetById, presetGoal } from "../../../src/core/goals/presets";
import { goalSummary, missingTopicIds, rangeText, roundsOf, skillColor } from "../../../src/core/goals/progress";
import { vocabGoalProvider } from "../../../src/core/vocab/goalProvider";
import type { GrammarAttempt, GrammarTopicStatus } from "../../../src/core/model/grammar";
import type { VocabEntry } from "../../../src/core/model/entry";

let n = 0;
const att = (topicId: string, objectiveId: string, correct: boolean): GrammarAttempt => ({
  id: `a${++n}`, questionId: "q", topicId, objectiveId, at: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(), correct, given: "x",
});
const entry = (word: string, over: Partial<VocabEntry> = {}): VocabEntry =>
  ({ id: word, word, liked: true, level: "", definitionZh: "", ...over }) as VocabEntry;

function providers(st: Record<string, GrammarTopicStatus>, attempts: GrammarAttempt[] = [], entries: VocabEntry[] = []) {
  return {
    grammar: grammarGoalProvider({ statusOf: (id) => st[id] ?? "new", attempts: (id) => (id ? attempts.filter((a) => a.topicId === id) : attempts) }),
    vocab: vocabGoalProvider(() => entries),
  };
}

describe("grammar goal provider (規劃書 17 §2.14)", () => {
  it("a new topic needs 4 per key point at 75%: 3 objectives → 12–16", () => {
    const p = providers({});
    const e = p.grammar.estimate({ kind: "grammar", topicId: "past-simple", why: "", level: "base" });
    expect(e).toEqual({ lo: 12, hi: 16 });
  });

  it("uses what's answered and the topic's own rate (clamped 50–95%); due = 2–3; mastered = 0", () => {
    const a = [att("past-simple", "regular", true), att("past-simple", "regular", true), att("past-simple", "regular", false)];
    const p = providers({ "past-simple": "learning" }, a);
    // regular: max(3-3, 4-2)=2; irregular, time-markers: 4 each → 10; rate 2/3 → ceil(10/0.667)=15
    expect(p.grammar.estimate({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ lo: 10, hi: 15 });
    expect(providers({ "past-simple": "due" }).grammar.estimate({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ lo: 2, hi: 3 });
    expect(providers({ "past-simple": "mastered" }).grammar.estimate({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ lo: 0, hi: 0 });
    expect(p.grammar.objectives({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ stable: 0, total: 3 });
    expect(p.grammar.practiced({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ answered: 3, correct: 2 });
    expect(providers({}).grammar.practiced({ kind: "grammar", topicId: "past-simple", why: "", level: "base" })).toEqual({ answered: 0, correct: 0 });
  });
});

describe("goal summary", () => {
  const goal = presetGoal(presetById("work")!, new Date());
  it("counts what's in hand, what's missing, words in the list and rounds", () => {
    const p = providers(
      { "past-simple": "mastered", "prepositions-time-place": "mastered", "basic-conjunctions": "due" },
      [],
      [entry("result in", { srs: { state: 2, stability: 30 } as VocabEntry["srs"] }), entry("lead a project")]
    );
    const s = goalSummary(goal, p);
    expect(s.grammar).toMatchObject({ total: 5, have: 2 });
    expect(missingTopicIds(goal, p)).toEqual(["present-perfect-vs-past", "relative-clauses-basic", "basic-conjunctions"]);
    expect(s.vocab).toEqual({ total: 5, inList: 2, mature: 1 });
    expect(s.rounds).toEqual(roundsOf(s.questions));
    expect(rangeText({ lo: 3, hi: 4 })).toBe("3–4");
    expect(rangeText({ lo: 3, hi: 3 })).toBe("3");
  });

  it("an excluded skill doesn't count; an unliked word isn't in the list", () => {
    const g = { ...goal, skills: goal.skills.map((s, i) => (i === 2 ? { ...s, excluded: true } : s)) };
    const s = goalSummary(g, providers({}, [], [entry("result in", { liked: false })]));
    expect(s.grammar.total).toBe(4);
    expect(s.vocab.inList).toBe(0);
  });

  it("colours grammar skills in order, six at most, never red or yellow", () => {
    expect([0, 1, 2, 3, 4].map((i) => skillColor(goal, i))).toEqual(["blue", "orange", "green", "purple", "pink"]);
  });
});
