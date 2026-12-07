import { describe, expect, it, vi } from "vitest";
import type { GoalRecord } from "../../../src/core/goals/model";
import { GoalAdjust, adjustGoalText, parseAdjust } from "../../../src/services/goals/GoalAdjust";

function goal(): GoalRecord {
  return {
    id: "g1",
    title: { en: "Travel", zh: "旅行" },
    text: "旅行",
    updatedAt: "2026-12-01T00:00:00Z",
    stages: [
      { id: "r1s1", round: 1, title: "機場", canDo: "問路", days: 7, startedAt: "2026-12-01T00:00:00Z", practices: [{ kind: "vocab", words: ["gate"] }] },
      { id: "r1s2", round: 1, title: "餐廳", canDo: "點餐", days: 7, practices: [{ kind: "vocab", words: ["menu", "bill", "tip"] }, { kind: "grammar", topicIds: ["a/b"] }] },
      { id: "r1s3", round: 1, title: "旅館", canDo: "訂房", days: 7, practices: [{ kind: "work", prompt: "寫" }] },
    ],
  } as unknown as GoalRecord;
}

function make(reply: string) {
  let g = goal();
  const upsert = vi.fn((x: GoalRecord) => void (g = x));
  const ai = { run: vi.fn(async () => ({ text: reply })), cancel: vi.fn() };
  const adj = new GoalAdjust({
    ai: ai as never,
    store: { ensureLoaded: async () => {}, goals: () => [g], upsertGoal: upsert },
    aiReady: () => true,
    catalog: () => "a/b — x",
    hasTopic: (id) => id === "a/b" || id === "c/d",
    clock: () => new Date("2026-12-08T00:00:00Z"),
  });
  return { adj, upsert, get: () => g, ai };
}

describe("GoalAdjust (規劃書 18 P3 跟 Buddy 改目標)", () => {
  it("parses a reply with and without changes", () => {
    expect(parseAdjust("no json")).toBeNull();
    expect(parseAdjust('{"reply":"好","changes":[]}')).toEqual({ reply: "好", changes: [] });
    expect(parseAdjust('x {"reply":"r","changes":[{"stageId":"s","days":9,"addWords":["a"]},{"title":"no id"}]} y')?.changes).toEqual([{ stageId: "s", days: 9, addWords: ["a"] }]);
  });

  it("the prompt text marks which stages have started", () => {
    const t = adjustGoalText(goal());
    expect(t).toContain("r1s1（已開始）");
    expect(t).toContain("r1s2（未開始）");
  });

  it("propose drops changes to started or unknown stages and saves nothing", async () => {
    const { adj, upsert } = make('{"reply":"r","changes":[{"stageId":"r1s1","days":3},{"stageId":"zzz","days":3},{"stageId":"r1s2","days":10}]}');
    const p = await adj.propose("g1", "太重了");
    expect(p?.changes).toEqual([{ stageId: "r1s2", days: 10 }]);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("apply only changes stages that have not started", () => {
    const { adj, get } = make("{}");
    const r = adj.apply("g1", [
      { stageId: "r1s1", title: "不該改", days: 3 },
      { stageId: "r1s2", title: "點餐", days: 20, removeWords: ["BILL"], addWords: ["Check", "2bad!"], topicIds: ["c/d", "fake"] },
    ]);
    expect(r).toEqual({ ok: true, changed: ["r1s2"] });
    const [s1, s2, s3] = get().stages!;
    expect(s1.title).toBe("機場");
    expect(s1.days).toBe(7);
    expect(s2.title).toBe("點餐");
    expect(s2.days).toBe(14);
    expect(s2.practices).toEqual([{ kind: "vocab", words: ["menu", "tip", "check"] }, { kind: "grammar", topicIds: ["c/d"] }]);
    expect(s3.title).toBe("旅館");
    expect(get().updatedAt).toBe("2026-12-08T00:00:00.000Z");
  });

  it("apply with only started stages or invalid topics changes nothing", () => {
    const { adj, upsert } = make("{}");
    expect(adj.apply("g1", [{ stageId: "r1s1", days: 4 }])).toEqual({ ok: false, reason: "nothing" });
    expect(adj.apply("g1", [{ stageId: "r1s2", topicIds: ["fake"] }])).toEqual({ ok: false, reason: "nothing" });
    expect(adj.apply("nope", [])).toEqual({ ok: false, reason: "no-goal" });
    expect(upsert).not.toHaveBeenCalled();
  });
});
