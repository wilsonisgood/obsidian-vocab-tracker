import { describe, expect, it, vi } from "vitest";
import { defaultLearnerProfile } from "../../../src/core/model/settings";
import type { GoalRecord, GoalStage } from "../../../src/core/goals/model";
import { grammarGoalProvider } from "../../../src/core/grammar/goalProvider";
import { vocabGoalProvider } from "../../../src/core/vocab/goalProvider";
import { GoalService, type GoalServiceDeps } from "../../../src/services/goals/GoalService";
import { goalRecap, goalRecapUser, type GoalRecapInput } from "../../../src/services/ai/tasks/goalRecap";
import { GOAL_TASKS } from "../../../src/services/ai/tasks/goalPlan";

const stage = (id: string, o: Partial<GoalStage> = {}): GoalStage => ({ id, round: 1, title: `階段 ${id}`, canDo: "說早上做了什麼", days: 7, practices: [{ kind: "work", prompt: "x" }], ...o });

function make(opts: { stages?: GoalStage[]; reply?: unknown; throws?: boolean; noContext?: boolean; ready?: boolean } = {}) {
  let goals: GoalRecord[] = [
    { id: "a", source: "ai", text: "目標 a", title: { en: "", zh: "a" }, sample: [], skills: [], createdAt: "2026-12-01", updatedAt: "x", stagesNote: "舊的話", stages: opts.stages ?? [stage("r1s1", { startedAt: "2026-12-01T00:00:00Z" }), stage("r1s2")] },
  ];
  const run = vi.fn(async () => {
    if (opts.throws) throw new Error("boom");
    return { text: JSON.stringify(opts.reply ?? { recap: "這週你寫了早上的事。", roundRecap: "" }), usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain" };
  });
  const recapContext = vi.fn(async () => ({ practices: "單字 5/5", cards: "過去式" }));
  let tick = Date.parse("2026-12-07T00:00:00Z");
  const deps: GoalServiceDeps = {
    ai: { run, cancel: vi.fn() } as unknown as GoalServiceDeps["ai"],
    store: { ensureLoaded: async () => {}, goals: () => goals, upsertGoal: (g) => (goals = [...goals.filter((x) => x.id !== g.id), g]) },
    providers: () => ({ grammar: grammarGoalProvider({ statusOf: () => "new", attempts: () => [] }), vocab: vocabGoalProvider(() => []) }),
    aiReady: () => opts.ready ?? true,
    planContext: async () => ({ level: "", catalog: "", status: { mastered: [], learning: [], due: [] }, background: "", pace: [] }),
    difficulty: () => undefined,
    order: () => 0,
    topicStatus: () => "new",
    addWord: async () => undefined,
    clock: () => new Date((tick += 1000)),
    ...(opts.noContext ? {} : { recapContext }),
  };
  const service = new GoalService(deps);
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { service, run, recapContext, flush, get: () => service.get("a")! };
}

describe("goal recap", () => {
  it("completeStage triggers a recap saved on the stage; the round note stays", async () => {
    const t = make();
    t.service.completeStage("a", "r1s1", "right");
    expect(t.service.isRecapping("a", "r1s1")).toBe(true);
    await t.flush();
    expect(t.service.isRecapping("a", "r1s1")).toBe(false);
    expect(t.get().stages![0].recap).toBe("這週你寫了早上的事。");
    expect(t.get().stagesNote).toBe("舊的話");
    const input = (t.run.mock.calls[0] as unknown as [unknown, GoalRecapInput])[1];
    expect(input.round).toBeUndefined();
    expect(input.next).toEqual({ title: "階段 r1s2", canDo: "說早上做了什麼" });
    expect(input.stage.feedback).toBe("right");
  });

  it("the last stage of a round also writes the round review into stagesNote", async () => {
    const t = make({ stages: [stage("r1s1", { doneAt: "2026-12-05T00:00:00Z", recap: "第一週好" }), stage("r1s2", { startedAt: "2026-12-05T00:00:00Z" })], reply: { recap: "第二週", roundRecap: "整輪都很穩，可以排下一輪。" } });
    t.service.completeStage("a", "r1s2", "tooMuch");
    await t.flush();
    expect(t.get().stages![1].recap).toBe("第二週");
    expect(t.get().stagesNote).toBe("整輪都很穩，可以排下一輪。");
    const input = (t.run.mock.calls[0] as unknown as [unknown, GoalRecapInput])[1];
    expect(input.round).toEqual({ n: 1, stages: [{ title: "階段 r1s1", recap: "第一週好" }, { title: "階段 r1s2" }] });
    expect(input.next).toBeUndefined();
  });

  it("clips to 200 characters", async () => {
    const t = make({ reply: { recap: "好".repeat(300), roundRecap: "" } });
    t.service.completeStage("a", "r1s1", "right");
    await t.flush();
    expect(Array.from(t.get().stages![0].recap!)).toHaveLength(200);
  });

  it("a failing recap never blocks the completion", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = make({ throws: true });
    t.service.completeStage("a", "r1s1", "right");
    await t.flush();
    expect(t.get().stages![0].doneAt).toBeTruthy();
    expect(t.get().stages![0].recap).toBeUndefined();
    expect(t.get().stages![1].startedAt).toBeTruthy();
    expect(t.service.isRecapping("a", "r1s1")).toBe(false);
    err.mockRestore();
  });

  it("asks nothing without recapContext or with AI off, or when already done", async () => {
    const a = make({ noContext: true });
    a.service.completeStage("a", "r1s1", "right");
    const b = make({ ready: false });
    b.service.completeStage("a", "r1s1", "right");
    const c = make();
    c.service.completeStage("a", "r1s1", "right");
    c.service.completeStage("a", "r1s1", "right");
    await Promise.all([a.flush(), b.flush(), c.flush()]);
    expect(a.run).not.toHaveBeenCalled();
    expect(b.run).not.toHaveBeenCalled();
    expect(c.run).toHaveBeenCalledTimes(1);
  });
});

describe("goal.recap task", () => {
  it("is fast, registered, warm in tone, and parses a clean pair", () => {
    const input: GoalRecapInput = { goal: { text: "寫感謝信", title: "感謝信" }, stage: { title: "我的一天", canDo: "說早上做了什麼" }, practices: "單字 5/5", cards: "過去式", next: { title: "週末", canDo: "說週末去哪" } };
    const req = goalRecap.build(input, { profile: defaultLearnerProfile(), history: [] });
    expect(goalRecap.tier).toBe("fast");
    expect(GOAL_TASKS).toContain(goalRecap);
    expect(JSON.stringify(req)).toContain("學習夥伴");
    expect(goalRecapUser(input)).toContain("〔下一階段〕週末");
    expect(goalRecapUser(input)).not.toContain("〔整輪回顧〕");
    expect(goalRecap.parse!({ text: "{\"recap\":\" 好 \"}" } as never)).toEqual({ recap: "好", roundRecap: "" });
  });
});
