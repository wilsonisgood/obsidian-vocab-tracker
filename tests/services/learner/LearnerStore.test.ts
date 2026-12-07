import { afterEach, describe, expect, it, vi } from "vitest";
import type { GrammarAttempt, GrammarQuestion } from "../../../src/core/model/grammar";
import type { LearnEvent, LearnerShard } from "../../../src/core/model/learner";
import type { PracticeQuestion } from "../../../src/core/model/practice";
import { addToPool, removeFromPool } from "../../../src/core/practice/pool";
import { recordWrong } from "../../../src/core/practice/mistakes";
import { LEARNER_SHARD, LearnerStore } from "../../../src/services/learner/LearnerStore";
import { emptyLearnerShard, learnerFingerprint, mergeLearner, normalizeLearnerShard } from "../../../src/services/learner/learnerMerge";
import { MemoryStorage } from "../ai/fakes";

const F = { kind: "word" as const, id: "w" };
const ev = (id: string, at = "2026-10-12T00:00:00Z"): LearnEvent => ({ id, at, track: "vocab", focus: F, result: "wrong" });
const saved = (s: MemoryStorage) => s.shards.get(LEARNER_SHARD) as LearnerShard;
const NOW = new Date("2026-10-13T08:00:00Z");

function setup() {
  const storage = new MemoryStorage();
  let clock = NOW.getTime();
  const store = new LearnerStore({ storage, clock: () => new Date((clock += 1000)) });
  return { storage, store };
}
function q(id: string): GrammarQuestion {
  return { id, topicId: "t1", objectiveId: "a", type: "choice", stem: id, answer: "x", explanation: "", errorTag: "article", createdAt: "2026-09-01T00:00:00Z" };
}
const att = (id: string, questionId: string, correct: boolean): GrammarAttempt => ({
  id, questionId, topicId: "t1", objectiveId: "a", at: "2026-10-01T00:00:00Z", correct, given: "y",
});

describe("LearnerStore", () => {
  afterEach(() => vi.useRealTimers());

  it("loads lazily, once, tolerating a missing file", async () => {
    const { storage, store } = setup();
    expect(store.loaded).toBe(false);
    await Promise.all([store.ensureLoaded(), store.ensureLoaded()]);
    expect(store.learnEvents()).toEqual([]);
    expect(store.filter("grammar")).toBeUndefined();
    expect(storage.writes).toBe(0);
  });

  it("emits and debounces one write for several changes", async () => {
    vi.useFakeTimers();
    const { storage, store } = setup();
    await store.ensureLoaded();
    const seen: string[] = [];
    store.events.on("event:add", (e) => seen.push(`e:${e.id}`));
    store.events.on("pool:change", (t) => seen.push(`p:${t}`));
    store.events.on("filter:change", (t) => seen.push(`f:${t}`));
    store.addEvent(ev("a"));
    store.addEvent(ev("a"));
    store.upsertPool(addToPool([], "grammar", [{ questionId: "q1" }, { questionId: "q2" }], NOW));
    store.setFilter("vocab", { level: 1 });
    await vi.advanceTimersByTimeAsync(600);
    await store.flush();
    expect(seen).toEqual(["e:a", "p:grammar", "f:vocab"]);
    expect(storage.writes).toBe(1);
    expect(saved(storage).events).toHaveLength(1);
    expect(saved(storage).pool).toHaveLength(2);
    expect(store.filter("vocab")).toEqual({ level: 1 });
    expect(store.pool("grammar")).toHaveLength(2);
  });

  it("filters events and tracks mistakes through resolve and reopen", async () => {
    const { store } = setup();
    await store.ensureLoaded();
    store.addEvent(ev("a"));
    store.addEvent({ ...ev("b"), track: "grammar", focus: { kind: "sense", id: "s" } });
    expect(store.learnEvents({ track: "grammar" }).map((e) => e.id)).toEqual(["b"]);
    expect(store.learnEvents({ focusId: "w" }).map((e) => e.id)).toEqual(["a"]);
    const m = recordWrong(undefined, "grammar", "q1", F, NOW);
    store.upsertMistake(m);
    expect(store.mistakes()).toHaveLength(1);
    store.upsertMistake({ ...m, resolvedAt: NOW.toISOString() });
    expect(store.mistakes()).toHaveLength(0);
    expect(store.mistake("grammar:q1")?.resolvedAt).toBeDefined();
  });

  it("merges two devices' shards and keeps both events after reload", async () => {
    vi.useFakeTimers();
    const { storage, store } = setup();
    storage.shards.set(LEARNER_SHARD, { events: [ev("disk")], pool: [], mistakes: [], filters: [], questions: [], meta: {} });
    await store.ensureLoaded();
    store.addEvent(ev("mine", "2026-10-12T01:00:00Z"));
    await store.flush();
    expect(saved(storage).events.map((e) => e.id).sort()).toEqual(["disk", "mine"]);
    // another device's file lands
    storage.shards.set(LEARNER_SHARD, { events: [ev("other", "2026-10-12T02:00:00Z")], pool: [], mistakes: [], filters: [], questions: [], meta: {} });
    await store.reload();
    expect(store.learnEvents().map((e) => e.id).sort()).toEqual(["disk", "mine", "other"]);
    await vi.advanceTimersByTimeAsync(600);
    await store.flush();
    expect(saved(storage).events).toHaveLength(3);
  });

  it("an older disk copy does not bring a removed pool item back", async () => {
    vi.useFakeTimers();
    const { storage, store } = setup();
    const [item] = addToPool([], "grammar", [{ questionId: "q1" }], new Date("2026-10-01T00:00:00Z"));
    storage.shards.set(LEARNER_SHARD, { events: [], pool: [item], mistakes: [], filters: [], questions: [], meta: {} });
    await store.ensureLoaded();
    store.upsertPool([removeFromPool(item, "answered", NOW)]);
    await store.flush();
    storage.shards.set(LEARNER_SHARD, { events: [], pool: [item], mistakes: [], filters: [], questions: [], meta: {} });
    await store.reload();
    expect(store.pool("grammar")).toEqual([]);
    expect(addToPool(store.allPool(), "grammar", [{ questionId: "q1" }], NOW)).toEqual([]);
  });

  it("migrates grammar once", async () => {
    vi.useFakeTimers();
    const { storage, store } = setup();
    expect(store.migrateFromGrammar([], [])).toBe(false); // not loaded yet
    await store.ensureLoaded();
    const qs = [q("q1"), q("q2")];
    const as = [att("a1", "q1", false)];
    expect(store.migrateFromGrammar(qs, as)).toBe(true);
    const snapshot = JSON.stringify([store.learnEvents(), store.pool("grammar"), store.mistakes()]);
    expect(store.migrateFromGrammar(qs, as)).toBe(false);
    expect(JSON.stringify([store.learnEvents(), store.pool("grammar"), store.mistakes()])).toBe(snapshot);
    expect(store.learnEvents().map((e) => e.id)).toEqual(["g:a1"]);
    expect(store.mistakes().map((m) => m.id)).toEqual(["grammar:q1"]);
    expect(store.pool("grammar").map((p) => p.questionId)).toEqual(["q2"]);
    await store.flush();
    expect(saved(storage).meta.grammarMigratedAt).toBeDefined();
    // a fresh store on the same disk does not migrate again
    const again = new LearnerStore({ storage });
    await again.ensureLoaded();
    expect(again.migrateFromGrammar(qs, as)).toBe(false);
  });

  it("stores practice questions, queries by track, survives a flush and an old file", async () => {
    vi.useFakeTimers();
    const { storage, store } = setup();
    storage.shards.set(LEARNER_SHARD, { events: [], pool: [], mistakes: [], filters: [], meta: {} });
    await store.ensureLoaded();
    expect(store.practiceQuestions()).toEqual([]);
    const pq = (id: string, track: "poly" | "vocab"): PracticeQuestion => ({
      id, track, scenario: { id: "s", scene: "x", seq: 1 }, kind: "which-sense", text: "[[a]]",
      options: [{ id: "a", text: "x" }, { id: "b", text: "y" }], answerId: "a", explanation: "e",
      focus: { kind: "word", id: "w" }, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
    });
    const seen: string[] = [];
    store.events.on("question:upsert", (l) => seen.push(...l.map((x) => x.id)));
    store.upsertPracticeQuestions([pq("a", "poly"), pq("b", "vocab")]);
    store.upsertPracticeQuestions([{ ...pq("a", "poly"), explanation: "new" }]);
    expect(store.practiceQuestions("poly").map((x) => x.explanation)).toEqual(["new"]);
    expect(store.practiceQuestions()).toHaveLength(2);
    expect(store.practiceQuestion("b")?.track).toBe("vocab");
    expect(seen).toEqual(["a", "b", "a"]);
    await store.flush();
    expect(saved(storage).questions.map((x) => x.id).sort()).toEqual(["a", "b"]);
  });
});

describe("LearnerStore reading log", () => {
  it("merges same day/path/heading and answers range queries", () => {
    const { store } = setup();
    store.recordReading({ path: "a.md", title: "T", heading: "H", kind: "word" });
    store.recordReading({ path: "a.md", title: "T", heading: "H", kind: "add" });
    store.recordReading({ path: "a.md", title: "T", kind: "paragraph" });
    const day = store.readingBetween("2000-01-01", "2999-01-01");
    expect(day).toHaveLength(2);
    expect(day[0].kinds).toEqual(["word", "add"]);
    expect(store.readingOn("1999-01-01")).toEqual([]);
  });
  it("records a diary pick once, normalized", () => {
    const { store } = setup();
    store.recordDiaryPick({ kind: "place", key: "Kyoto!", day: "2026-10-16" });
    store.recordDiaryPick({ kind: "place", key: "kyoto", day: "2026-10-17" });
    expect(store.diaryPicks()).toHaveLength(1);
    expect(store.diaryPicks()[0].key).toBe("kyoto");
  });
});

describe("placement", () => {
  const P = (at: string, knownWords: string[]) => ({ at, vocab: { A1: { known: 1, unsure: 0, unknown: 0 } }, knownWords, grammar: [{ stageId: "time/1", answer: "known" as const }] });

  it("is stored, emitted and read back from disk", async () => {
    const { storage, store } = setup();
    await store.ensureLoaded();
    const seen: unknown[] = [];
    store.events.on("placement:change", (p) => seen.push(p));
    expect(store.placement()).toBeUndefined();
    store.setPlacement(P("2026-12-01T00:00:00.000Z", ["go"]));
    expect(seen).toHaveLength(1);
    await store.flush();
    const again = new LearnerStore({ storage });
    await again.ensureLoaded();
    expect(again.placement()!.knownWords).toEqual(["go"]);
  });

  it("merges: newer at wins, known words are unioned; bad data is dropped", () => {
    const a = { ...emptyLearnerShard(), placement: P("2026-12-01T00:00:00.000Z", ["go", "Run"]) };
    const b = { ...emptyLearnerShard(), placement: P("2026-12-05T00:00:00.000Z", ["eat", "run"]) };
    const m = mergeLearner(a, b).placement!;
    expect(m.at).toBe("2026-12-05T00:00:00.000Z");
    expect([...m.knownWords].sort()).toEqual(["eat", "go", "run"]);
    expect(mergeLearner(a, emptyLearnerShard()).placement!.at).toBe(a.placement.at);
    expect(learnerFingerprint(mergeLearner(a, b))).not.toBe(learnerFingerprint(a));
    expect(normalizeLearnerShard({ placement: { at: "bad" } }).placement).toBeUndefined();
    expect(normalizeLearnerShard({ placement: { at: "2026-12-01T00:00:00Z", vocab: { A1: { known: -1 }, X: {} }, knownWords: [1, "Go"], grammar: [{ stageId: "a", answer: "x" }, { stageId: "b", answer: "unsure" }] } }).placement)
      .toEqual({ at: "2026-12-01T00:00:00Z", vocab: { A1: { known: 0, unsure: 0, unknown: 0 } }, knownWords: ["go"], grammar: [{ stageId: "b", answer: "unsure" }] });
  });
});
