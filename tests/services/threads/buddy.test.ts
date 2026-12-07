import { describe, expect, it } from "vitest";
import type { ShareItem } from "../../../src/core/learner/sharePick";
import type { AskEvent } from "../../../src/core/model/learner";
import type { NavTarget } from "../../../src/core/buddy/navTargets";
import { VocabStore } from "../../../src/core/store/VocabStore";
import { ThreadService } from "../../../src/services/threads/ThreadService";
import { MemoryStorage } from "../ai/fakes";
import { FakeAi, result, render, type Script } from "./fakes";

function setup(
  script: Script = async () => result("ok"),
  buddyContext?: (taskId: string) => Promise<string>,
  extra: Partial<ConstructorParameters<typeof ThreadService>[0]> = {}
) {
  const store = new VocabStore({ entries: [] }, async () => {});
  const got: AskEvent[] = [];
  let n = 0;
  let tick = 0;
  const ai = new FakeAi(script);
  const threads = new ThreadService({
    storage: new MemoryStorage(), store, ai, notes: { read: async () => "x" },
    newId: () => `id${++n}`, onAsked: (e) => got.push(e), buddyContext,
    clock: () => new Date(Date.UTC(2026, 9, 1, 0, 0, ++tick)),
    ...extra,
  });
  return { threads, ai, got };
}

describe("ThreadService buddy", () => {
  it("askBuddy(null) starts a new buddy thread and returns its id", async () => {
    const { threads } = setup();
    const id = await threads.askBuddy(null, { taskId: "buddy.custom", question: "hi" });
    expect(id).toMatch(/^buddy:/);
    const th = threads.get(id as string);
    expect(th?.anchor).toEqual({ kind: "buddy" });
    expect(th?.turns).toHaveLength(2);
  });

  it("askBuddy(id) continues the same thread and replays history", async () => {
    const { threads, ai } = setup();
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "one" })) as string;
    expect(await threads.askBuddy(id, { taskId: "buddy.plan" })).toBe(id);
    expect(threads.get(id)?.turns).toHaveLength(4);
    expect(ai.requests[1].messages.length).toBe(3);
  });

  it("refuses an id that belongs to another kind of thread", async () => {
    const { threads } = setup();
    await threads.ask({ threadId: "word:x", anchor: { kind: "trivia" } as never, taskId: "buddy.custom", input: { context: "" }, display: "d" });
    expect(await threads.askBuddy("word:x", { taskId: "buddy.custom", question: "q" })).toBeNull();
  });

  it("buddyThreads lists live buddy threads, newest first", async () => {
    const { threads } = setup();
    const a = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "a" })) as string;
    const b = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "b" })) as string;
    expect(threads.buddyThreads().map((x) => x.id)).toEqual([b, a]);
    await threads.askBuddy(a, { taskId: "buddy.custom", question: "again" });
    expect(threads.buddyThreads().map((x) => x.id)).toEqual([a, b]);
    await threads.deleteThread(b);
    expect(threads.buddyThreads().map((x) => x.id)).toEqual([a]);
  });

  it("reports surface buddy to onAsked", async () => {
    const { threads, got } = setup();
    await threads.askBuddy(null, { taskId: "buddy.level" });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ surface: "buddy", taskId: "buddy.level", ok: true, custom: false });
  });

  it("feeds the context into the cached block; a failing context becomes empty", async () => {
    const ok = setup(undefined, async () => "【學習紀錄摘要】\n- X");
    await ok.threads.askBuddy(null, { taskId: "buddy.custom", question: "q" });
    expect(render(ok.ai.requests[0])).toContain("(cache) ──\n〔學習者背景〕\n【學習紀錄摘要】");
    const bad = setup(undefined, async () => {
      throw new Error("boom");
    });
    await bad.threads.askBuddy(null, { taskId: "buddy.custom", question: "q" });
    expect(bad.ai.requests[0].system.slice(1).some((b) => b.cache)).toBe(false);
  });
});

describe("buddy.share", () => {
  const word = (w: string): ShareItem => ({ kind: "word", key: `w:${w}`, word: w, meaning: "意思" });

  it("hands one picked item to the prompt and avoids the last picks", async () => {
    const { threads, ai } = setup(undefined, undefined, { shareMaterial: async () => [word("a"), word("b")], random: () => 0 });
    const id = (await threads.askBuddy(null, { taskId: "buddy.share" })) as string;
    expect(render(ai.requests[0])).toContain("單字：a（意思）");
    expect(render(ai.requests[0])).toContain("這次的問法：");
    expect(threads.get(id)?.turns[0].shareSubject).toBe("a");
    await threads.askBuddy(id, { taskId: "buddy.share" });
    expect(render(ai.requests[1])).toContain("單字：b（意思）");
  });

  it("a word with its source paragraph is asked in context; one without isn't", async () => {
    const withSource: ShareItem = { kind: "word", key: "w:a", word: "a", sourceTitle: "Cooking", sourceParagraph: "She wore an apron." };
    const a = setup(undefined, undefined, { shareMaterial: async () => [withSource], random: () => 0 });
    await a.threads.askBuddy(null, { taskId: "buddy.share" });
    expect(render(a.ai.requests[0])).toContain("這個字出自「Cooking」的這一段");
    expect(render(a.ai.requests[0])).toContain("She wore an apron.");
    const turn = a.threads.buddyThreads()[0].turns[0];
    expect(turn.shareSource).toEqual({ kind: "word", word: "a", title: "Cooking", text: "She wore an apron." });
    const b = setup(undefined, undefined, { shareMaterial: async () => [word("a")], random: () => 0 });
    await b.threads.askBuddy(null, { taskId: "buddy.share" });
    expect(render(b.ai.requests[0])).not.toContain("這個字出自");
  });

  it("with no material, invites a chat about what he read", async () => {
    const { threads, ai } = setup(undefined, undefined, { shareMaterial: async () => [] });
    await threads.askBuddy(null, { taskId: "buddy.share" });
    expect(render(ai.requests[0])).toContain("目前找不到他最近讀過的東西");
  });
});

describe("buddy context by task", () => {
  it("passes the task id to buddyContext", async () => {
    const seen: string[] = [];
    const { threads } = setup(undefined, async (taskId) => (seen.push(taskId), ""));
    const id = (await threads.askBuddy(null, { taskId: "buddy.grammar" })) as string;
    await threads.askBuddy(id, { taskId: "buddy.custom", question: "q" });
    expect(seen).toEqual(["buddy.grammar", "buddy.custom"]);
  });
});

describe("buddy suggestions", () => {
  it("parses the 〔接著聊〕 line into the answer turn, keeping the raw text", async () => {
    const { threads } = setup(async () => result("好的。\n〔接著聊〕貓的英文｜點餐用語｜夢想旅行"));
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "q" })) as string;
    const answer = threads.get(id)?.turns[1];
    expect(answer?.suggestions).toEqual(["貓的英文", "點餐用語", "夢想旅行"]);
    expect(answer?.content).toContain("〔接著聊〕");
  });
  it("no line, no suggestions", async () => {
    const { threads } = setup();
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "q" })) as string;
    expect(threads.get(id)?.turns[1].suggestions).toBeUndefined();
  });
});

describe("buddy archive (oldest 8 of 10 live groups, one note a day)", () => {
  function withArchive(over: { fail?: boolean; digest?: boolean; saved?: Set<string> } = {}) {
    const files = new Map<string, string>();
    const saved: string[] = [];
    let n = 0;
    const s = setup(
      async (req) => (JSON.stringify(req).includes("整理一段英文學習對話") ? result('{"topics":["T1"],"words":["apple"]}') : result("ok **banana**")),
      undefined,
      {
        newId: () => `id${++n}`,
        buddyArchive: {
          folder: () => "vocab-list/討論串",
          exists: (p) => files.has(p),
          create: async (p, c) => {
            if (over.fail) throw new Error("disk full");
            files.set(p, c);
          },
          process: async (p, fn) => void files.set(p, fn(files.get(p) as string)),
          onSaved: (p) => saved.push(p),
          digestReady: () => !!over.digest,
          isSavedWord: (w) => (over.saved ?? new Set(["banana"])).has(w),
        },
      }
    );
    return { ...s, files, saved };
  }
  const ask = (threads: ThreadService, id: string | null, n: number) => threads.askBuddy(id, { taskId: "buddy.custom", question: `q${n}` });
  const live = (threads: ThreadService, id: string) => threads.get(id)?.turns.filter((t) => !t.deletedAt && t.role === "user").map((t) => t.question);
  const flush = () => new Promise((r) => setTimeout(r, 5));
  async function fill(threads: ThreadService, id: string | null, from: number, to: number) {
    let tid = id;
    for (let n = from; n < to; n++) tid = (await ask(threads, tid, n)) as string;
    await flush();
    return tid as string;
  }

  it("waits for 10, writes one day note, deletes the oldest 8 (tombstones), keeps 2", async () => {
    const { threads, files, saved } = withArchive();
    const id = await fill(threads, null, 0, 9);
    expect(files.size).toBe(0);
    await ask(threads, id, 9);
    await flush();
    expect(saved).toHaveLength(1);
    const [path, md] = [...files.entries()][0];
    expect(path).toMatch(/^vocab-list\/討論串\/Buddy-\d{4}-\d{2}-\d{2}\.md$/);
    expect(md).toContain("**你**（");
    expect(md).toContain("：q7");
    expect(md).not.toContain("：q8");
    expect(md).toContain('words: ["banana"]');
    expect(live(threads, id)).toEqual(["q8", "q9"]);
    expect(threads.get(id)?.archivedCount).toBe(8);
    expect(threads.get(id)?.turns).toHaveLength(20);
  });

  it("a second tidy-up the same day goes into the same note", async () => {
    const { threads, files, saved } = withArchive();
    const id = await fill(threads, null, 0, 10);
    await fill(threads, id, 10, 18);
    expect(files.size).toBe(1);
    expect(saved).toHaveLength(2);
    const md = [...files.values()][0];
    expect(md.indexOf("第 1–8 則")).toBeGreaterThan(0);
    expect(md.indexOf("第 1–8 則")).toBeLessThan(md.indexOf("第 9–16 則"));
    expect(threads.get(id)?.archivedCount).toBe(16);
  });

  it("uses the AI digest when ready", async () => {
    const { threads, files } = withArchive({ digest: true });
    await fill(threads, null, 0, 10);
    const md = [...files.values()][0];
    expect(md).toContain("：T1");
    expect(md).toContain('words: ["apple"]');
  });

  it("deletes nothing when the note can't be written", async () => {
    const { threads, files } = withArchive({ fail: true });
    const id = await fill(threads, null, 0, 10);
    expect(files.size).toBe(0);
    expect(live(threads, id)).toHaveLength(10);
    expect(threads.get(id)?.archivedCount).toBeUndefined();
  });

  it("tidyBuddyNow: under 4 groups does nothing", async () => {
    const { threads, files } = withArchive();
    const id = await fill(threads, null, 0, 3);
    expect(await threads.tidyBuddyNow(id)).toBe(0);
    expect(files.size).toBe(0);
    expect(live(threads, id)).toEqual(["q0", "q1", "q2"]);
    expect(threads.get(id)?.archivedCount).toBeUndefined();
  });

  it("tidyBuddyNow: 6 groups -> tidies 4, keeps 2, and auto-tidy continues from there", async () => {
    const { threads, files, saved } = withArchive();
    const id = await fill(threads, null, 0, 6);
    expect(await threads.tidyBuddyNow(id)).toBe(4);
    expect(live(threads, id)).toEqual(["q4", "q5"]);
    expect(threads.get(id)?.archivedCount).toBe(4);
    expect(saved).toHaveLength(1);
    expect([...files.values()][0]).toContain("：q3");
    await fill(threads, id, 6, 14);
    expect(threads.get(id)?.archivedCount).toBe(12);
    expect(live(threads, id)).toEqual(["q12", "q13"]);
  });

  it("tidyBuddyNow: a note that can't be written throws and tombstones nothing", async () => {
    const { threads } = withArchive({ fail: true });
    const id = await fill(threads, null, 0, 6);
    await expect(threads.tidyBuddyNow(id)).rejects.toThrow("disk full");
    expect(live(threads, id)).toHaveLength(6);
    expect(threads.get(id)?.archivedCount).toBeUndefined();
  });

  it("a batch already in the note isn't written twice, yet the chat is tidied", async () => {
    const { threads, files, saved } = withArchive();
    const id = await fill(threads, null, 0, 10);
    const t = threads.get(id);
    // pretend another device tidied the same batch: counter lost, note kept
    if (t) delete t.archivedCount;
    for (const turn of t?.turns ?? []) delete turn.deletedAt;
    const before = [...files.values()][0];
    await threads.archiveBuddy(id);
    expect([...files.values()][0]).toBe(before);
    expect(saved).toHaveLength(1);
    expect(live(threads, id)).toEqual(["q8", "q9"]);
  });
});

describe("buddy P2 context, surprise, topic log", () => {
  const q = { source: "player" as const, kind: "grammar", text: "He ___ home.", options: ["go", "goes"], answered: false, focus: { kind: "grammar-objective" as const, id: "t/o" } };

  it("stores ctx (goals filled in) on the user turn and puts the question in the prompt without the answer", async () => {
    const { threads, ai } = setup(undefined, undefined, { activeGoals: () => [{ goalId: "g1", stageId: "s1" }] });
    const id = (await threads.askBuddy(null, { taskId: "buddy.q.why", ctx: { via: "orb", page: "practice", question: { ...q, tag: "文法 · 三單" } } })) as string;
    expect(threads.get(id)?.turns[0].ctx).toMatchObject({ via: "orb", page: "practice", goals: [{ goalId: "g1", stageId: "s1" }] });
    const sent = render(ai.requests[0]);
    expect(sent).toContain("〔這一題〕");
    expect(sent).toContain("題目：He ___ home.");
    expect(sent).toContain("還沒作答");
    expect(sent).not.toContain("正確答案");
    await threads.askBuddy(id, { taskId: "buddy.q.why", ctx: { via: "orb", question: { ...q, answered: true, answer: "goes", given: "go", correct: false } } });
    expect(render(ai.requests[1])).toContain("正確答案：goes");
  });

  it("puts the nav list in and only the nav ids listed come back as markers", async () => {
    const targets: NavTarget[] = [{ id: "practice:grammar", label: "文法練習", hint: "" }];
    const { threads, ai } = setup(async () => result("去練習吧\n〔表情〕🎉\n〔帶你去〕practice:grammar\n〔接著聊〕a｜b｜c"), undefined, { navTargets: () => targets });
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "q" })) as string;
    expect(render(ai.requests[0])).toContain("practice:grammar — 文法練習");
    expect(threads.get(id)?.turns[1]).toMatchObject({ goTo: ["practice:grammar"], emoji: "🎉" });
  });

  it("a surpriseHint gives the prompt the hint and marks the answer; setSurpriseVerdict records the vote", async () => {
    const votes: string[] = [];
    const shown: string[] = [];
    const seen: string[] = [];
    const { threads, ai } = setup(undefined, undefined, {
      surpriseHint: (text) => (seen.push(text), { kind: "poem", hint: "〔這輪可以加一點：詩詞〕" }),
      onSurpriseShown: (k) => shown.push(k),
      onSurpriseVote: (k, v) => votes.push(`${k}:${v}`),
    });
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "我好累" })) as string;
    expect(seen[0]).toContain("我好累");
    expect(render(ai.requests[0])).toContain("〔這輪可以加一點：詩詞〕");
    const answer = threads.get(id)!.turns[1];
    expect(answer.surprise).toBe("poem");
    expect(shown).toEqual(["poem"]);
    threads.setSurpriseVerdict(id, answer.id, "like");
    expect(threads.get(id)!.turns[1].surpriseVerdict).toBe("like");
    expect(votes).toEqual(["poem:like"]);
    // a turn without a surprise ignores the vote
    threads.setSurpriseVerdict(id, threads.get(id)!.turns[0].id, "less");
    expect(votes).toHaveLength(1);
  });

  it("no surpriseHint result: nothing in the prompt, nothing on the turn", async () => {
    const { threads, ai } = setup(undefined, undefined, { surpriseHint: () => null });
    const id = (await threads.askBuddy(null, { taskId: "buddy.custom", question: "q" })) as string;
    expect(ai.requests[0].messages.at(-1)?.content).not.toContain("〔這輪可以加一點");
    expect(threads.get(id)!.turns[1].surprise).toBeUndefined();
  });

  it("no surprise while asking about a practice question", async () => {
    const { threads } = setup(undefined, undefined, { surpriseHint: () => ({ kind: "joke", hint: "x" }) });
    const id = (await threads.askBuddy(null, { taskId: "buddy.q.extend", ctx: { via: "orb", question: q } })) as string;
    expect(threads.get(id)!.turns[1].surprise).toBeUndefined();
  });

  it("digest picks knowledge points; the 8 groups' question foci + valid picks reach saveTopicLog", async () => {
    const files = new Map<string, string>();
    const saved: import("../../../src/core/learner/topicLog").TopicLogEntry[] = [];
    let n = 0;
    const { threads, ai } = setup(
      async (req) => (JSON.stringify(req).includes("整理一段英文學習對話") ? result('{"topics":["T1"],"knowledge":["g:present","bogus"]}') : result("ok")),
      undefined,
      {
        newId: () => `id${++n}`,
        digestRefs: () => "g:present — 現在式",
        validRef: (id) => (id === "g:present" ? { kind: "grammar-objective", id: "present/a" } : null),
        saveTopicLog: (e) => saved.push(e),
        buddyArchive: {
          folder: () => "f", exists: (p) => files.has(p), create: async (p, c) => void files.set(p, c),
          process: async (p, fn) => void files.set(p, fn(files.get(p) as string)), digestReady: () => true,
        },
      }
    );
    let id: string | null = null;
    for (let i = 0; i < 10; i++) {
      id = await threads.askBuddy(id, { taskId: "buddy.custom", question: `q${i}`, ...(i === 2 ? { ctx: { via: "orb" as const, question: q } } : {}) });
    }
    await new Promise((r) => setTimeout(r, 5));
    const digestReq = ai.requests.find((r) => JSON.stringify(r).includes("整理一段英文學習對話"));
    expect(JSON.stringify(digestReq)).toContain("〔知識點清單〕");
    expect(JSON.stringify(digestReq)).toContain("g:present — 現在式");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ threadId: id, start: 0, topics: ["g:present"] });
    expect(saved[0].refs).toEqual([{ kind: "grammar-objective", id: "t/o" }, { kind: "grammar-objective", id: "present/a" }]);
    expect(saved[0].notePath).toMatch(/^f\//);
  });

  it("digest memory reaches saveMemory (規劃書 18 P3 長期記憶)", async () => {
    const files = new Map<string, string>();
    const got: { kind: string; text: string }[][] = [];
    let n = 0;
    const { threads } = setup(
      async (req) =>
        JSON.stringify(req).includes("整理一段英文學習對話")
          ? result('{"topics":[],"memory":[{"kind":"motivation","text":"為了明年的日本旅行"},{"kind":"bogus","text":"x"}]}')
          : result("ok"),
      undefined,
      {
        newId: () => `id${++n}`,
        saveMemory: (m) => got.push(m),
        buddyArchive: {
          folder: () => "f", exists: (p) => files.has(p), create: async (p, c) => void files.set(p, c),
          process: async (p, fn) => void files.set(p, fn(files.get(p) as string)), digestReady: () => true,
        },
      }
    );
    let id: string | null = null;
    for (let i = 0; i < 10; i++) id = await threads.askBuddy(id, { taskId: "buddy.custom", question: `q${i}` });
    await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual([[{ kind: "motivation", text: "為了明年的日本旅行" }]]);
  });
});
