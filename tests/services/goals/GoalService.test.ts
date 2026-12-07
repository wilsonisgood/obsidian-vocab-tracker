import { describe, expect, it, vi } from "vitest";
import { defaultLearnerProfile } from "../../../src/core/model/settings";
import { topicById, GRAMMAR_TOPICS } from "../../../src/core/grammar/catalog";
import type { GoalRecord, SkillStatus } from "../../../src/core/goals/model";
import { grammarGoalProvider } from "../../../src/core/grammar/goalProvider";
import { vocabGoalProvider } from "../../../src/core/vocab/goalProvider";
import type { VocabEntry } from "../../../src/core/model/entry";
import { GoalService, type GoalServiceDeps } from "../../../src/services/goals/GoalService";
import { goalPlan, goalPlanUser } from "../../../src/services/ai/tasks/goalPlan";
import { goalStages, goalStagesUser, type GoalStagesInput } from "../../../src/services/ai/tasks/goalStages";
import { stageProgress, currentStage, MAX_ACTIVE_STAGED, type WordStageState } from "../../../src/core/goals/stages";
import { candidateWords } from "../../../src/core/goals/stagePlan";
import type { PlacementResult } from "../../../src/core/learner/placement";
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

const PLACEMENT: PlacementResult = { at: "x", vocab: { A1: { known: 4, unsure: 0, unknown: 16 } }, knownWords: [], grammar: [] };
const wordsOf = () => candidateWords(PLACEMENT, () => "none").flatMap((g) => g.words);

function makeStaged(opts: { replies?: unknown[]; ready?: boolean; placement?: PlacementResult | undefined; seedGoals?: number; planner?: boolean; throws?: boolean } = {}) {
  const [w1, w2, w3, w4] = wordsOf();
  const good = { reject: "", note: "先從生活開始。", stages: [
    { title: "我的一天", canDo: "說早上做了什麼", days: 7, words: [w1, w2, "zzzz-not-candidate"], senseIds: ["nope.id"], topicIds: ["past-simple", "nope-id"], work: "寫寫我的一天" },
    { title: "週末", canDo: "說週末去哪", days: 7, words: [w2, w3, w4], senseIds: [], topicIds: [], work: "寫寫週末" },
  ] };
  const replies = [...(opts.replies ?? [good])];
  const run = vi.fn(async () => {
    if (opts.throws) throw new Error("boom");
    return { text: JSON.stringify(replies.length > 1 ? replies.shift() : replies[0]), usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain" };
  });
  let goals: GoalRecord[] = [];
  let seq = 0;
  let tick = Date.parse("2026-12-07T00:00:00Z");
  const status: Record<string, SkillStatus> = {};
  const deps: GoalServiceDeps = {
    ai: { run, cancel: vi.fn() } as unknown as GoalServiceDeps["ai"],
    store: { ensureLoaded: async () => {}, goals: () => goals, upsertGoal: (g) => (goals = [...goals.filter((x) => x.id !== g.id), g]) },
    providers: () => ({ grammar: grammarGoalProvider({ statusOf: (id) => status[id] ?? "new", attempts: () => [] }), vocab: vocabGoalProvider(() => []) }),
    aiReady: () => opts.ready ?? true,
    planContext: async () => ({ level: "", catalog: "", status: { mastered: [], learning: [], due: [] }, background: "", pace: [] }),
    difficulty: () => undefined,
    order: () => 0,
    topicStatus: () => "new",
    addWord: async () => undefined,
    clock: () => new Date((tick += 1000)),
    newId: () => `g${++seq}`,
    ...(opts.planner === false
      ? {}
      : {
          stagePlanner: {
            placement: () => ("placement" in opts ? opts.placement : PLACEMENT),
            wordState: (): WordStageState => "none",
            context: async () => ({ level: "A2", catalog: "past-simple — 過去式", status: { mastered: [], learning: [], due: [] }, background: "", dailyMinutes: 10, actualMinutes: null }),
          },
        }),
  };
  const service = new GoalService(deps);
  const add = (id: string, extra: Partial<GoalRecord> = {}) => {
    const g: GoalRecord = { id, source: "ai", text: `目標 ${id}`, title: { en: "", zh: id }, sample: [], skills: [], createdAt: `2026-12-0${goals.length + 1}`, updatedAt: "x", ...extra };
    goals = [...goals, g];
    return g;
  };
  for (let i = 0; i < (opts.seedGoals ?? 0); i++) add(`s${i}`, { stages: [{ id: "r1s1", round: 1, title: "t", canDo: "", days: 7, practices: [{ kind: "work", prompt: "x" }], startedAt: "2026-12-01T00:00:00Z" }] });
  return { service, run, add, all: () => goals, w: [w1, w2, w3, w4] };
}

describe("GoalService stages", () => {
  it("fails with ai-off, no-placement, too-many-active", async () => {
    const t1 = makeStaged({ ready: false });
    t1.add("a");
    expect(await t1.service.planStages("a")).toEqual({ ok: false, reason: "ai-off" });
    const t2 = makeStaged({ planner: false });
    t2.add("a");
    expect(await t2.service.planStages("a")).toEqual({ ok: false, reason: "ai-off" });
    const t3 = makeStaged({ placement: undefined });
    t3.add("a");
    expect(await t3.service.planStages("a")).toEqual({ ok: false, reason: "no-placement" });
    expect(t3.run).not.toHaveBeenCalled();
    const t4 = makeStaged({ seedGoals: MAX_ACTIVE_STAGED });
    t4.add("a");
    expect(await t4.service.planStages("a")).toEqual({ ok: false, reason: "too-many-active" });
    expect(t4.run).not.toHaveBeenCalled();
  });

  it("rejects a non-learning goal, and errors when two answers hold nothing usable", async () => {
    const t1 = makeStaged({ replies: [{ reject: "這不是英文目標", note: "", stages: [] }] });
    t1.add("a");
    expect(await t1.service.planStages("a")).toEqual({ ok: false, reason: "rejected", message: "這不是英文目標" });
    expect(t1.all()[0].stages).toBeUndefined();
    const t2 = makeStaged({ replies: [{ reject: "", note: "", stages: [{ title: "x", canDo: "", days: 7, words: ["not-a-candidate"], senseIds: [], topicIds: [], work: "" }] }] });
    t2.add("a");
    const r = await t2.service.planStages("a");
    expect(r).toMatchObject({ ok: false, reason: "error" });
    expect(t2.run).toHaveBeenCalledTimes(2);
    const t3 = makeStaged({ throws: true });
    t3.add("a");
    expect(await t3.service.planStages("a")).toMatchObject({ ok: false, reason: "error", message: "boom" });
  });

  it("saves cleaned stages; the first one is started", async () => {
    const t2 = makeStaged();
    t2.add("a", { skills: [{ kind: "grammar", topicId: "past-simple", why: "", level: "base" }] });
    const events: boolean[] = [];
    t2.service.events.on("goal:planning", (e) => events.push(e.busy));
    expect(await t2.service.planStages("a")).toEqual({ ok: true });
    const g = t2.all().find((x) => x.id === "a")!;
    expect(g.stages!.map((s) => s.id)).toEqual(["r1s1", "r1s2"]);
    expect(g.stages![0].startedAt).toBeTruthy();
    expect(g.stages![1].startedAt).toBeUndefined();
    expect(g.stages![0].practices).toEqual([
      { kind: "vocab", words: [t2.w[0], t2.w[1]] },
      { kind: "grammar", topicIds: ["past-simple"] },
      { kind: "work", prompt: "寫寫我的一天" },
    ]);
    // the second stage can't reuse w[1]
    expect(g.stages![1].practices[0]).toEqual({ kind: "vocab", words: [t2.w[2], t2.w[3]] });
    expect(g.stagesNote).toBe("先從生活開始。");
    expect(events).toEqual([true, false]);
  });

  it("asks again after a first answer with no usable stage", async () => {
    const w = wordsOf()[0];
    const t = makeStaged({ replies: [{ reject: "", note: "", stages: [] }, { reject: "", note: "ok", stages: [{ title: "a", canDo: "b", days: 7, words: [w], senseIds: [], topicIds: [], work: "" }] }] });
    t.add("a");
    expect(await t.service.planStages("a")).toEqual({ ok: true });
    expect(t.run).toHaveBeenCalledTimes(2);
  });

  it("completeStage starts the next one; extend, pause and resume work", async () => {
    const t = makeStaged();
    t.add("a");
    await t.service.planStages("a");
    t.service.extendStage("a", "r1s1", 2);
    t.service.extendStage("a", "r1s1", 3);
    expect(t.service.get("a")!.stages![0].extraDays).toBe(5);
    t.service.completeStage("a", "r1s1", "tooMuch");
    const g = t.service.get("a")!;
    expect(g.stages![0]).toMatchObject({ feedback: "tooMuch" });
    expect(g.stages![0].doneAt).toBeTruthy();
    expect(g.stages![1].startedAt).toBeTruthy();
    expect(currentStage(g)!.id).toBe("r1s2");
    t.service.pause("a");
    expect(t.service.get("a")!.pausedAt).toBeTruthy();
    expect(t.service.resume("a")).toBe(true);
    expect(t.service.get("a")!.pausedAt).toBeUndefined();
  });

  it("resume is refused while three other goals are going", async () => {
    const t = makeStaged({ seedGoals: MAX_ACTIVE_STAGED });
    t.add("p", { pausedAt: "2026-12-01", stages: [{ id: "r1s1", round: 1, title: "t", canDo: "", days: 7, practices: [{ kind: "work", prompt: "x" }] }] });
    expect(t.service.resume("p")).toBe(false);
    expect(t.service.get("p")!.pausedAt).toBe("2026-12-01");
    t.service.pause("s0");
    expect(t.service.resume("p")).toBe(true);
  });

  it("planNextRound errors until the round is done, then adds round 2 from s3", async () => {
    const t = makeStaged();
    t.add("a");
    await t.service.planStages("a");
    expect(await t.service.planNextRound("a")).toMatchObject({ ok: false, reason: "error" });
    expect(t.run).toHaveBeenCalledTimes(1);
    t.service.completeStage("a", "r1s1", "right");
    t.service.completeStage("a", "r1s2", "tooLittle");
    // planStages on a staged goal is planNextRound; round-1 words are taken
    expect(await t.service.planStages("a")).toEqual({ ok: true });
    const g = t.service.get("a")!;
    expect(g.stages!.map((s) => s.id)).toEqual(["r1s1", "r1s2", "r2s3", "r2s4"].slice(0, g.stages!.length));
    expect(g.stages![2].round).toBe(2);
    expect(g.stages![2].startedAt).toBeTruthy();
    const input = (t.run.mock.calls[1] as unknown as [unknown, GoalStagesInput])[1];
    expect(input.round).toBe(2);
    expect(input.lastRound).toEqual([{ title: "我的一天", feedback: "right" }, { title: "週末", feedback: "tooLittle" }]);
    void stageProgress;
  });
});

describe("goal.stages task", () => {
  it("is smart, caches the catalog and poly list, puts the record in the user turn", () => {
    const input: GoalStagesInput = {
      goal: { text: "寫感謝信", title: "感謝信", topicIds: ["past-simple"], phrases: ["stay in touch"] },
      round: 2,
      level: "B1",
      placement: "單字抽測：A1 …",
      knownEstimate: ["A1 約 200 字"],
      dailyMinutes: 15,
      actualMinutes: 12,
      lastRound: [{ title: "我的一天", feedback: "tooMuch" }],
      candidates: ["A1：apple, bread"],
      poly: "get.arrive — get：到達",
      catalog: "past-simple — 一般過去式",
      status: { mastered: ["past-simple"], learning: [], due: [] },
      background: "",
    };
    const req = goalStages.build(input, { profile: defaultLearnerProfile(), history: [] });
    expect(goalStages.tier).toBe("smart");
    expect(req.output?.name).toBe("goal_stages");
    expect(req.system.some((b) => b.cache && b.text.startsWith("〔多義詞清單〕"))).toBe(true);
    expect(req.system.some((b) => b.cache && b.text.startsWith("〔文法主題清單〕"))).toBe(true);
    const user = String(req.messages.at(-1)!.content);
    expect(user).toContain("〔目標〕寫感謝信");
    expect(user).toContain("我的一天：太多");
    expect(user).toContain("A1：apple, bread");
    expect(user).toContain("〔實際每天時間〕約 12 分鐘");
    expect(goalStagesUser({ ...input, lastRound: [], actualMinutes: null })).not.toContain("〔上一輪〕");
  });
});
