import { describe, expect, it } from "vitest";
import { candidateWords, parseStagePlan, type ParseStageOpts } from "../../../src/core/goals/stagePlan";
import { MAX_STAGES_PER_ROUND, type WordStageState } from "../../../src/core/goals/stages";
import { tierSize, type PlacementResult } from "../../../src/core/learner/placement";

const NOW = new Date("2026-12-07T10:00:00Z");
const opts = (over: Partial<ParseStageOpts> = {}): ParseStageOpts => ({
  round: 1,
  startIndex: 1,
  weeklyWordCap: 5,
  taken: new Set(),
  candidate: () => true,
  now: NOW,
  topicOk: (id) => id.startsWith("t-"),
  senseOk: (id) => id.startsWith("s."),
  ...over,
});
const stage = (over: Record<string, unknown> = {}) => ({ title: "我的一天", canDo: "說早上做了什麼", days: 7, words: ["apple"], senseIds: [], topicIds: [], work: "", ...over });

describe("parseStagePlan", () => {
  it("drops ids outside the lists and words that aren't candidates or are taken", () => {
    const r = parseStagePlan(
      { reject: "", note: "n", stages: [stage({ words: ["Apple", "bad", "taken"], senseIds: ["s.a", "x.b"], topicIds: ["t-1", "nope"], work: "寫一篇" })] },
      opts({ candidate: (w) => w !== "bad", taken: new Set(["taken"]) })
    );
    expect(r.stages[0].practices).toEqual([
      { kind: "vocab", words: ["apple"] },
      { kind: "poly", senseIds: ["s.a"] },
      { kind: "grammar", topicIds: ["t-1"] },
      { kind: "work", prompt: "寫一篇" },
    ]);
  });

  it("caps words per stage and does not reuse a word in a later stage", () => {
    const words = ["a", "b", "c", "d", "e", "f", "g"];
    const r = parseStagePlan({ stages: [stage({ words }), stage({ words: ["a", "g", "h"] })] }, opts());
    expect(r.stages[0].practices[0]).toEqual({ kind: "vocab", words: ["a", "b", "c", "d", "e"] });
    expect(r.stages[1].practices[0]).toEqual({ kind: "vocab", words: ["g", "h"] });
  });

  it("numbers a second round from s6 and only starts the first stage", () => {
    const r = parseStagePlan({ stages: [stage(), stage({ words: ["b"] })] }, opts({ round: 2, startIndex: 6 }));
    expect(r.stages.map((s) => s.id)).toEqual(["r2s6", "r2s7"]);
    expect(r.stages[0].startedAt).toBe(NOW.toISOString());
    expect(r.stages[1].startedAt).toBeUndefined();
  });

  it("drops stages without any practice and truncates to five", () => {
    const many = Array.from({ length: 8 }, (_, i) => stage({ words: [`w${i}`] }));
    const r = parseStagePlan({ stages: [stage({ words: [] }), ...many] }, opts());
    expect(r.stages).toHaveLength(MAX_STAGES_PER_ROUND);
    expect(r.stages[0].id).toBe("r1s1");
    expect(r.stages[0].practices[0]).toEqual({ kind: "vocab", words: ["w0"] });
  });

  it("clamps days to 3–14 (default 7) and returns a rejection as is", () => {
    const r = parseStagePlan({ stages: [stage({ days: 1 }), stage({ days: 30, words: ["b"] }), stage({ days: undefined, words: ["c"] })] }, opts());
    expect(r.stages.map((s) => s.days)).toEqual([3, 14, 7]);
    expect(parseStagePlan({ reject: "這不是學習目標", stages: [stage()] }, opts())).toEqual({ stages: [], note: "", reject: "這不是學習目標" });
    expect(parseStagePlan("junk", opts()).stages).toEqual([]);
  });

  it("start: false leaves every stage unstarted", () => {
    expect(parseStagePlan({ stages: [stage()] }, opts({ start: false })).stages[0].startedAt).toBeUndefined();
  });
});

const placement = (a1: number, a2: number): PlacementResult => ({
  at: "x",
  vocab: { A1: { known: a1, unsure: 0, unknown: 20 - a1 }, A2: { known: a2, unsure: 0, unknown: 20 - a2 } },
  knownWords: [],
  grammar: [],
});

describe("candidateWords", () => {
  const none = (): WordStageState => "none";
  it("starts from the lowest tier known under 90%", () => {
    expect(candidateWords(placement(20, 5), none).map((g) => g.tier)).toEqual(["A2", "B1", "B2"]);
    expect(candidateWords(placement(5, 5), none)[0].tier).toBe("A1");
    // A1 well known, A2 not sampled: A2 is where it starts.
    expect(candidateWords({ ...placement(20, 0), vocab: { A1: { known: 20, unsure: 0, unknown: 0 } } }, none)[0].tier).toBe("A2");
  });
  it("respects max and only takes words in state none", () => {
    const g = candidateWords(placement(5, 5), none, 100);
    expect(g.reduce((n, x) => n + x.words.length, 0)).toBeLessThanOrEqual(100);
    expect(g.reduce((n, x) => n + x.words.length, 0)).toBeGreaterThan(50);
    const skipA = candidateWords(placement(5, 5), (w) => (w.startsWith("a") ? "studied" : "none"), 600);
    expect(skipA.flatMap((x) => x.words).some((w) => w.startsWith("a"))).toBe(false);
    expect(tierSize("A1")).toBeGreaterThan(0);
  });
});
