import { describe, expect, it, vi } from "vitest";
import { defaultLearnerProfile } from "../../../src/core/model/settings";
import { topicById, GRAMMAR_TOPICS } from "../../../src/core/grammar/catalog";
import type { GoalRecord, SkillStatus } from "../../../src/core/goals/model";
import { grammarGoalProvider } from "../../../src/core/grammar/goalProvider";
import { vocabGoalProvider } from "../../../src/core/vocab/goalProvider";
import type { VocabEntry } from "../../../src/core/model/entry";
import { GoalService, type GoalServiceDeps } from "../../../src/services/goals/GoalService";
import { goalPlan, goalPlanUser } from "../../../src/services/ai/tasks/goalPlan";
import { grammarQuestions } from "../../../src/services/ai/tasks/grammarQuestions";

const PLAN = {
  reject: "",
  title_en: "Write a thank-you note",
  title_zh: "寫感謝信",
  topics: [
    { id: "past-simple", why: "回想一起做過的事", kind: "base", before: "", after: "" },
    { id: "gerund-infinitive-intro", why: "thank you for helping", kind: "precise", before: "Thank you for help me.", after: "Thank you for helping me." },
    { id: "nope-id", why: "x", kind: "rich", before: "", after: "" },
  ],
  sample: [{ en: "Thank you for helping me. I learned so much.", marks: [{ text: "helping", topicId: "gerund-infinitive-intro" }, { text: "learned", topicId: "past-simple" }] }],
  phrases: [{ text: "stay in touch", zh: "保持聯絡", example: "I would love to stay in touch." }],
  buddy: "你的過去式很穩。",
  basis: ["已掌握 1 個主題"],
};

function make(opts: { plan?: unknown[]; ready?: boolean; status?: Record<string, SkillStatus>; entries?: VocabEntry[] } = {}) {
  let goals: GoalRecord[] = [];
  const replies = [...(opts.plan ?? [PLAN])];
  const run = vi.fn(async () => ({ text: JSON.stringify(replies.length > 1 ? replies.shift() : replies[0]), usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain" }));
  const entries = opts.entries ?? [];
  const status = opts.status ?? { "past-simple": "mastered" };
  const addWord = vi.fn(async (w: { word: string; zh: string; example: string; origin: string }) => {
    const e = { id: `e-${w.word}`, word: w.word, liked: true, origin: w.origin, example: w.example, definitionZh: w.zh } as VocabEntry;
    entries.push(e);
    return e;
  });
  let tick = Date.parse("2026-12-06T00:00:00Z");
  let seq = 0;
  const deps: GoalServiceDeps = {
    ai: { run, cancel: vi.fn() } as unknown as GoalServiceDeps["ai"],
    store: { ensureLoaded: async () => {}, goals: () => goals, upsertGoal: (g) => (goals = [...goals.filter((x) => x.id !== g.id), g]) },
    providers: () => ({
      grammar: grammarGoalProvider({ statusOf: (id) => status[id] ?? "new", attempts: () => [] }),
      vocab: vocabGoalProvider(() => entries),
    }),
    aiReady: () => opts.ready ?? true,
    planContext: async () => ({ level: "", catalog: "past-simple — 一般過去式", status: { mastered: [], learning: [], due: [] }, background: "", pace: [] }),
    difficulty: (id) => topicById(id)?.difficulty,
    order: (id) => GRAMMAR_TOPICS.findIndex((t) => t.id === id),
    topicStatus: (id) => status[id] ?? "new",
    addWord,
    clock: () => new Date((tick += 1000)),
    newId: () => `g${++seq}`,
  };
  return { service: new GoalService(deps), run, addWord, all: () => goals, entries };
}

describe("GoalService", () => {
  it("a preset is created once; with AI off nothing is sent", () => {
    const { service, run } = make({ ready: false });
    const g = service.createPreset("work")!;
    expect(g.id).toBe("preset:work");
    expect(service.createPreset("work")).toBe(g);
    expect(service.list()).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("a preset with AI on keeps its topics and only gets a personal Buddy note", async () => {
    const { service, run } = make();
    const g = service.createPreset("work")!;
    await vi.waitFor(() => expect(service.isPersonalizing(g.id)).toBe(false));
    expect(run).toHaveBeenCalledTimes(1);
    const input = (run.mock.calls[0] as unknown[])[1] as { seedTopics: string[] };
    expect(input.seedTopics).toContain("present-perfect-vs-past");
    const now = service.get(g.id)!;
    expect(now.buddy).toBe("你的過去式很穩。");
    expect(now.skills).toEqual(g.skills);
  });

  it("plan → preview (nothing saved) → create; unknown ids gone; unticked skills excluded", async () => {
    const { service, all } = make();
    const r = await service.plan("寫一封感謝信給前同事");
    if (!("ok" in r)) throw new Error("rejected");
    expect(all()).toEqual([]);
    expect(r.ok.skills.flatMap((s) => (s.kind === "grammar" ? [s.topicId] : []))).toEqual(["past-simple", "gerund-infinitive-intro"]);
    const g = service.createFromDraft("寫一封感謝信給前同事", r.ok, new Set([2]));
    expect(g.source).toBe("ai");
    expect(g.skills[2]).toMatchObject({ kind: "vocab", excluded: true });
    expect(service.list().map((x) => x.id)).toEqual([g.id]);
  });

  it("rejects a non-English task; a bad plan is asked for once more", async () => {
    const a = make({ plan: [{ ...PLAN, reject: "這不是英文表達任務" }] });
    expect(await a.service.plan("教我寫 Python")).toEqual({ reject: "這不是英文表達任務" });
    const bad = { ...PLAN, topics: [PLAN.topics[0]] };
    const b = make({ plan: [bad, PLAN] });
    const r = await b.service.plan("x");
    expect("ok" in r).toBe(true);
    expect(b.run).toHaveBeenCalledTimes(2);
    const c = make({ plan: [bad, bad] });
    await expect(c.service.plan("x")).rejects.toThrow();
  });

  it("＋ 加入 adds through the plugin flow with origin goal:<id> and the example; existing words aren't re-added", async () => {
    const { service, addWord } = make({ ready: false });
    const g = service.createPreset("work")!;
    const idx = g.skills.findIndex((s) => s.kind === "vocab");
    const e = await service.addVocab(g.id, idx);
    expect(addWord).toHaveBeenCalledWith({ word: "be responsible for", zh: "負責…", example: "I was responsible for the company website and two mobile apps.", origin: "goal:preset:work" });
    expect(service.get(g.id)!.skills[idx]).toMatchObject({ entryId: e!.id });
    // 全部加入 skips the one already in
    const n = await service.addAllVocab(g.id);
    expect(n).toBe(4);
    expect(addWord).toHaveBeenCalledTimes(5);
  });

  it("delete leaves a tombstone; adjust unticks and appends same-route topics without moving indexes", () => {
    const { service, all } = make({ ready: false });
    const g = service.createPreset("work")!;
    service.adjust(g.id, new Set([1]), ["present-perfect-intro"]);
    const a = service.get(g.id)!;
    expect(a.skills[1].excluded).toBe(true);
    expect(a.skills.at(-1)).toMatchObject({ kind: "grammar", topicId: "present-perfect-intro" });
    expect(a.skills.slice(0, g.skills.length).map((s) => s.kind)).toEqual(g.skills.map((s) => s.kind));
    service.delete(g.id);
    expect(service.list()).toEqual([]);
    expect(all()[0].deletedAt).toBeDefined();
    // adding the preset again brings it back
    expect(service.createPreset("work")!.deletedAt).toBeUndefined();
  });

  it("focus is taken once", () => {
    const { service } = make();
    service.focus("x");
    expect(service.takeFocus()).toBe("x");
    expect(service.takeFocus()).toBeNull();
  });
});

describe("goal.plan task", () => {
  it("is smart, sends the catalog as a cached block and the record in the user turn", () => {
    const req = goalPlan.build(
      { goal: "寫感謝信", level: "B1", catalog: "past-simple — 一般過去式", status: { mastered: ["past-simple"], learning: [], due: [] }, background: "", pace: [], seedTopics: ["past-simple"] },
      { profile: defaultLearnerProfile(), history: [] }
    );
    expect(goalPlan.tier).toBe("smart");
    expect(req.output?.name).toBe("goal_plan");
    expect(req.system.some((b) => b.cache && b.text.startsWith("〔文法主題清單〕"))).toBe(true);
    const user = String(req.messages.at(-1)!.content);
    expect(user).toContain("〔目標〕寫感謝信");
    expect(user).toContain("已掌握：past-simple");
    expect(user).toContain("〔建議主題〕past-simple");
    expect(goalPlanUser({ goal: "x", level: "", catalog: "", status: { mastered: [], learning: [], due: [] }, background: "", pace: [] })).toContain("未指定（當作 A2）");
  });
});

describe("grammar.questions without sceneHint", () => {
  it("builds exactly the same request as before the field existed", () => {
    const topic = topicById("past-simple")!;
    const base = { targets: [{ topic, objectiveIds: [] }], knownTopicTitles: [], words: [], avoidStems: [] };
    const ctx = { profile: defaultLearnerProfile(), history: [] };
    expect(grammarQuestions.build({ ...base, sceneHint: undefined }, ctx)).toEqual(grammarQuestions.build(base, ctx));
    expect(JSON.stringify(grammarQuestions.build({ ...base, sceneHint: "寫感謝信" }, ctx))).toContain("〔情境〕");
  });
});
