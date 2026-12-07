import { describe, expect, it } from "vitest";
import { buildCards, cardsByDay, cardsOfStage, refKey } from "../../../src/core/buddy/cards";
import { careSignals, effectiveDailyWords, shouldAskCare } from "../../../src/core/buddy/care";
import { SONGS, pickSong } from "../../../src/core/buddy/songs";
import type { GoalRecord } from "../../../src/core/goals/model";
import { normalizeGoal } from "../../../src/core/goals/normalize";
import type { TopicLogEntry } from "../../../src/core/learner/topicLog";
import type { LearnEvent, TopicCard } from "../../../src/core/model/learner";
import { emptyLearnerShard, learnerFingerprint, mergeLearner, normalizeLearnerShard, pruneLearner } from "../../../src/services/learner/learnerMerge";

const log = (i: number, refs: TopicLogEntry["refs"], topics: string[] = []): TopicLogEntry => ({
  at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
  threadId: `t${i}`,
  start: 0,
  refs,
  topics,
});
const goal = (): GoalRecord => ({
  id: "g1", source: "ai", text: "", title: { en: "", zh: "" }, sample: [], skills: [], createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  stages: [
    { id: "r1s1", round: 1, title: "", canDo: "", days: 7, practices: [{ kind: "grammar", topicIds: ["tense"] }, { kind: "vocab", words: ["Apple"] }] },
    { id: "r1s2", round: 1, title: "", canDo: "", days: 7, practices: [{ kind: "poly", senseIds: ["get.arrive"] }] },
  ],
});
const label = (k: string) => (k === "word:w1" ? "apple" : k);

describe("cards", () => {
  it("refKey and where (grammar topic, sense, word by label)", () => {
    expect(refKey({ kind: "sense", id: "get.arrive" })).toBe("sense:get.arrive");
    const l = [log(1, [{ kind: "grammar-objective", id: "tense/past" }, { kind: "sense", id: "get.arrive" }, { kind: "word", id: "w1" }, { kind: "word", id: "w2" }])];
    const v = buildCards(l, [], [goal()], label);
    const by = (k: string) => v.find((x) => x.key === k)!;
    expect(by("grammar-objective:tense/past").where).toEqual([{ goalId: "g1", stageId: "r1s1" }]);
    expect(by("sense:get.arrive").where).toEqual([{ goalId: "g1", stageId: "r1s2" }]);
    expect(by("word:w1").where).toEqual([{ goalId: "g1", stageId: "r1s1" }]);
    expect(by("word:w2").where).toEqual([]);
    expect(cardsOfStage(v, "g1", "r1s1").map((x) => x.key).sort()).toEqual(["grammar-objective:tense/past", "word:w1"]);
  });
  it("merges entries into mergedInto, renames, hides, and flags rewrite at 3 new", () => {
    const l = [1, 2, 3].map((i) => log(i, [{ kind: "word", id: "a" }])).concat([log(4, [{ kind: "word", id: "b" }, { kind: "word", id: "a" }])]);
    const cards: TopicCard[] = [
      { key: "word:a", mergedInto: "word:b", updatedAt: "2026-12-02T00:00:00.000Z" },
      { key: "word:b", title: "B 卡", hidden: true, understanding: "懂了", basedOn: 1, updatedAt: "2026-12-02T00:00:00.000Z" },
    ];
    const v = buildCards(l, cards, [], (k) => k);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ key: "word:b", title: "B 卡", hidden: true, understanding: "懂了", needsRewrite: true });
    expect(v[0].entries).toHaveLength(4); // the entry touching both is counted once
    const fresh = buildCards(l, [{ ...cards[0], mergedInto: "word:b" }, { ...cards[1], basedOn: 2 }], [], (k) => k);
    expect(fresh[0].needsRewrite).toBe(false);
  });
  it("a merge cycle does not hang", () => {
    const cards: TopicCard[] = [
      { key: "word:a", mergedInto: "word:b", updatedAt: "2026-12-02T00:00:00.000Z" },
      { key: "word:b", mergedInto: "word:a", updatedAt: "2026-12-02T00:00:00.000Z" },
    ];
    expect(buildCards([log(1, [{ kind: "word", id: "a" }])], cards, [], (k) => k)).toHaveLength(1);
  });
  it("free topics need 3 mentions", () => {
    const two = [log(1, [], ["Travel Plans"]), log(2, [], ["travel  plans"])];
    expect(buildCards(two, [], [], (k) => k)).toEqual([]);
    const v = buildCards([...two, log(3, [], ["travel plans"])], [], [], (k) => k);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ key: "free:travel-plans", title: "Travel Plans" });
    expect(v[0].entries).toHaveLength(3);
  });
  it("cardsByDay groups newest day first", () => {
    const l = [log(1, []), { ...log(2, []), at: "2026-12-03T12:00:00.000Z" }];
    const d = cardsByDay(l);
    expect(d).toHaveLength(2);
    expect(d[0].day > d[1].day).toBe(true);
  });
});

const NOW = new Date("2026-12-08T12:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const ev = (i: number, at: string, result: LearnEvent["result"], ms?: number): LearnEvent => ({
  id: `e${i}`, at, track: "vocab", focus: { kind: "word", id: "w" }, result, ...(ms ? { ms, qtype: "choice" } : {}),
});

describe("care", () => {
  it("accuracy drop needs 15 points and enough answers", () => {
    const before = Array.from({ length: 10 }, (_, i) => ev(i, ago(10), i < 9 ? "correct" : "wrong")); // 90%
    const good = Array.from({ length: 10 }, (_, i) => ev(100 + i, ago(2), i < 8 ? "correct" : "wrong")); // 80%
    const bad = Array.from({ length: 10 }, (_, i) => ev(200 + i, ago(2), i < 7 ? "correct" : "wrong")); // 70%
    expect(careSignals([...before, ...good], 0, NOW).accuracyDrop).toBe(false);
    expect(careSignals([...before, ...bad], 0, NOW).accuracyDrop).toBe(true);
    expect(careSignals(bad, 0, NOW).accuracyDrop).toBe(false);
  });
  it("slower: recent 15 are 40% slower than the 15 before", () => {
    const mk = (recentMs: number) => [
      ...Array.from({ length: 15 }, (_, i) => ev(i, ago(5), "correct", 10_000)),
      ...Array.from({ length: 15 }, (_, i) => ev(50 + i, ago(1), "correct", recentMs)),
    ];
    expect(careSignals(mk(13_000), 0, NOW).slower).toBe(false);
    expect(careSignals(mk(14_000), 0, NOW).slower).toBe(true);
    expect(careSignals(mk(14_000).slice(10), 0, NOW).slower).toBe(false);
  });
  it("dueHeavy at 80", () => {
    expect(careSignals([], 79, NOW).dueHeavy).toBe(false);
    expect(careSignals([], 80, NOW).dueHeavy).toBe(true);
  });
  it("shouldAskCare", () => {
    const on = { accuracyDrop: false, slower: false, dueHeavy: true };
    const off = { accuracyDrop: false, slower: false, dueHeavy: false };
    expect(shouldAskCare(off, undefined, NOW)).toBe(false);
    expect(shouldAskCare(on, undefined, NOW)).toBe(true);
    expect(shouldAskCare(on, { lastAskedAt: ago(3), updatedAt: ago(3) }, NOW)).toBe(false);
    expect(shouldAskCare(on, { lastAskedAt: ago(8), updatedAt: ago(8) }, NOW)).toBe(true);
    expect(shouldAskCare(on, { reduceUntil: ago(-2), updatedAt: ago(8) }, NOW)).toBe(false);
    expect(shouldAskCare(on, { holidayUntil: ago(-2), updatedAt: ago(8) }, NOW)).toBe(false);
    expect(shouldAskCare(on, { holidayUntil: ago(1), updatedAt: ago(8) }, NOW)).toBe(true);
  });
  it("effectiveDailyWords", () => {
    expect(effectiveDailyWords(10, undefined, NOW)).toBe(10);
    expect(effectiveDailyWords(5, { reduceUntil: ago(-3), reduceFactor: 0.5, updatedAt: ago(1) }, NOW)).toBe(3);
    expect(effectiveDailyWords(10, { reduceUntil: ago(1), reduceFactor: 0.5, updatedAt: ago(5) }, NOW)).toBe(10);
    expect(effectiveDailyWords(10, { holidayUntil: ago(-1), reduceUntil: ago(-3), reduceFactor: 0.5, updatedAt: ago(1) }, NOW)).toBe(0);
  });
});

describe("songs", () => {
  it("has the 22 listed songs, picks by level with fallback", () => {
    expect(SONGS).toHaveLength(22);
    expect(pickSong("B1", () => 0).level).toBe("B1");
    expect(pickSong("B2", () => 0.99).level).toBe("B2");
    expect(pickSong("???", () => 0).level).toBe("A2");
    expect(pickSong("A1", () => 0.5).level).toBe("A2");
  });
});

describe("P3 shard fields", () => {
  const t0 = "2026-12-01T00:00:00.000Z";
  const t1 = "2026-12-02T00:00:00.000Z";
  it("normalizes, merges newer-wins, fingerprints and prunes", () => {
    const raw = {
      ...emptyLearnerShard(),
      topicCards: [{ key: "word:a", title: "x", updatedAt: t0 }, { key: "", updatedAt: t0 }, { key: "word:b" }],
      buddyMemory: { notes: Array.from({ length: 7 }, (_, i) => ({ kind: "likes", text: `n${i}`, at: new Date(Date.UTC(2026, 11, 1, i)).toISOString() })).concat([{ kind: "bad" as never, text: "z", at: t0 }]), updatedAt: t0 },
      care: { holidayUntil: t1, reduceFactor: 5, updatedAt: t0 },
    };
    const a = normalizeLearnerShard(raw);
    expect(a.topicCards).toHaveLength(1);
    expect(a.buddyMemory!.notes.map((n) => n.text)).toEqual(["n2", "n3", "n4", "n5", "n6"]);
    expect(a.care).toEqual({ holidayUntil: t1, updatedAt: t0 });
    const b = { ...emptyLearnerShard(), topicCards: [{ key: "word:a", title: "y", updatedAt: t1 }, { key: "word:c", updatedAt: t0 }], buddyMemory: { notes: [], updatedAt: t1 }, care: { updatedAt: t1 } };
    const m = mergeLearner(a, b);
    expect(m.topicCards!.map((c) => `${c.key}:${c.title ?? ""}`).sort()).toEqual(["word:a:y", "word:c:"]);
    expect(m.buddyMemory!.updatedAt).toBe(t1);
    expect(m.care).toEqual({ updatedAt: t1 });
    const fp = learnerFingerprint(m);
    expect(fp).toContain("K|word:a|");
    expect(fp).toContain("M|");
    expect(fp).toContain("C|");
    const p = pruneLearner(m, NOW.getTime());
    expect(p.topicCards).toHaveLength(2);
    expect(p.buddyMemory).toBeDefined();
    expect(p.care).toBeDefined();
  });
  it("reads GoalStage.recap back (<= 200 chars)", () => {
    const g = goal();
    g.stages![0].recap = "好".repeat(250);
    expect(normalizeGoal(JSON.parse(JSON.stringify(g)))!.stages![0].recap).toHaveLength(200);
  });
});
