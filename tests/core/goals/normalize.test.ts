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
