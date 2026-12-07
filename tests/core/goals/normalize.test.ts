import { describe, expect, it } from "vitest";
import { mergeGoals, normalizeGoal } from "../../../src/core/goals/normalize";
import { presetById, presetGoal } from "../../../src/core/goals/presets";
import { emptyLearnerShard, mergeLearner, normalizeLearnerShard } from "../../../src/services/learner/learnerMerge";

const g = (id: string, updatedAt: string, extra: object = {}) => ({ ...presetGoal(presetById("intro")!, new Date("2026-12-01T00:00:00Z")), id, updatedAt, ...extra });

describe("goals in learner.json", () => {
  it("round-trips a goal and drops junk", () => {
    const one = g("a", "2026-12-02T00:00:00.000Z");
    expect(normalizeGoal(JSON.parse(JSON.stringify(one)))).toEqual(one);
    expect(normalizeGoal({ id: "x" })).toBeNull();
    expect(normalizeGoal({ ...one, source: "other" })).toBeNull();
    // a broken skill keeps its slot so marks still line up
    const bad = normalizeGoal({ ...one, skills: [{ kind: "??" }, ...one.skills] })!;
    expect(bad.skills).toHaveLength(one.skills.length + 1);
    expect(bad.skills[0].excluded).toBe(true);
  });

  it("two devices each add a goal: both survive; the same goal keeps the newer edit, a delete included", () => {
    const a = { ...emptyLearnerShard(), goals: [g("a", "2026-12-02T00:00:00.000Z")] };
    const b = { ...emptyLearnerShard(), goals: [g("b", "2026-12-03T00:00:00.000Z")] };
    expect(mergeLearner(a, b).goals!.map((x) => x.id).sort()).toEqual(["a", "b"]);
    const del = { ...emptyLearnerShard(), goals: [g("a", "2026-12-05T00:00:00.000Z", { deletedAt: "2026-12-05T00:00:00.000Z" })] };
    expect(mergeLearner(a, del).goals![0].deletedAt).toBeDefined();
    expect(mergeLearner(del, a).goals![0].deletedAt).toBeDefined();
    expect(mergeGoals([], [])).toEqual([]);
    expect(normalizeLearnerShard(JSON.parse(JSON.stringify(a))).goals).toEqual(a.goals);
  });
});

describe("stages in goals", () => {
  const base = () => g("s", "2026-12-02T00:00:00.000Z");
  it("round-trips stages, pausedAt, share, stagesNote", () => {
    const one = {
      ...base(),
      stagesNote: "加油",
      pausedAt: "2026-12-03T00:00:00.000Z",
      share: 40,
      stages: [{ id: "r1s1", round: 1, title: "我的一天", canDo: "說早上", days: 7, extraDays: 2, startedAt: "2026-12-02T00:00:00.000Z", feedback: "right" as const, practices: [
        { kind: "vocab" as const, words: ["go"] }, { kind: "poly" as const, senseIds: ["get.arrive"] }, { kind: "grammar" as const, topicIds: ["t"] }, { kind: "work" as const, prompt: "寫" },
      ] }],
    };
    expect(normalizeGoal(JSON.parse(JSON.stringify(one)))).toEqual(one);
  });

  it("drops bad practices and stages, duplicate ids, bad share", () => {
    const out = normalizeGoal({
      ...base(), share: 150,
      stages: [
        { id: "r1s1", round: 1, title: "a", days: 7, practices: [{ kind: "vocab", words: ["a", "", 3, "b"] }, { kind: "work" }, { kind: "??" }, "x", { kind: "poly", senseIds: "nope" }] },
        { id: "r1s1", round: 1, title: "dup", practices: [] },
        { id: "", round: 1 }, { id: "x", round: 0 }, null,
      ],
    })!;
    expect(out.share).toBeUndefined();
    expect(out.stages).toHaveLength(1);
    expect(out.stages![0].practices).toEqual([{ kind: "vocab", words: ["a", "b"] }, { kind: "poly", senseIds: [] }]);
    expect(normalizeGoal({ ...base(), share: 1 })!.share).toBe(1);
  });

  it("an old goal without stages stays that way", () => {
    const out = normalizeGoal(JSON.parse(JSON.stringify(base())))!;
    expect(out.stages).toBeUndefined();
    expect(normalizeGoal({ ...base(), stages: [] })!.stages).toBeUndefined();
  });
});
