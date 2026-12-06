import { describe, expect, it, vi } from "vitest";
import { defaultLearnerProfile } from "../../../src/core/model/settings";
import { localDayOf } from "../../../src/core/learner/reading";
import type { GrammarNote, LearnEvent } from "../../../src/core/model/learner";
import { GrammarNoteService, NOTES_PER_DAY, type GrammarNoteServiceDeps } from "../../../src/services/grammar/GrammarNoteService";
import { grammarRecentNote, grammarRecentNoteUser, parseNote } from "../../../src/services/ai/tasks/grammarRecentNote";

const NOW = new Date(2026, 11, 6, 21, 0);
let n = 0;
const ev = (minAgo: number, result: LearnEvent["result"] = "correct", extra: Partial<LearnEvent> = {}): LearnEvent => ({
  id: `e${++n}`,
  at: new Date(NOW.getTime() - minAgo * 60_000).toISOString(),
  track: "grammar",
  focus: { kind: "grammar-objective", id: "passive-basic/form" },
  result,
  ...extra,
});

function make(opts: { events?: LearnEvent[]; note?: GrammarNote; ready?: boolean; fail?: boolean; text?: string } = {}) {
  const events = opts.events ?? [ev(10), ev(9, "wrong", { given: "built", questionId: "q1", errorTag: "voice" })];
  let note = opts.note;
  const run = vi.fn(async () => {
    if (opts.fail) throw new Error("boom");
    return { text: opts.text ?? "你今天練得很穩。", usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain", taskId: "grammar.recentNote", taskVersion: 1 };
  });
  const deps: GrammarNoteServiceDeps = {
    ai: { run, cancel: () => {} } as unknown as GrammarNoteServiceDeps["ai"],
    learner: {
      ensureLoaded: async () => {},
      learnEvents: () => events,
      grammarNote: () => note,
      setGrammarNote: (x) => (note = x),
    },
    aiReady: () => opts.ready ?? true,
    background: async () => "【學習紀錄摘要】\n- 文法：已掌握 3 個",
    topicTitle: (id) => (id === "passive-basic" ? "被動語態入門" : id),
    answerOf: (id) => (id === "q1" ? "was built" : undefined),
    dueTitles: () => ["基本連接詞"],
    clock: () => NOW,
  };
  return { service: new GrammarNoteService(deps), run, events, note: () => note };
}

describe("GrammarNoteService", () => {
  it("writes a note for new practice and stores basedOn / day / count", async () => {
    const { service, run, events, note } = make();
    await service.refresh();
    expect(run).toHaveBeenCalledTimes(1);
    expect(note()).toEqual({ text: "你今天練得很穩。", basedOn: events[1].at, at: NOW.toISOString(), day: localDayOf(NOW), count: 1 });
    const input = (run.mock.calls[0] as unknown[])[1] as { sessions: string; due: string[]; background: string };
    expect(input.sessions).toContain("被動語態入門：2 題對 1 題");
    expect(input.sessions).toContain("選了「built」（正確：was built）");
    expect(input.due).toEqual(["基本連接詞"]);
    // nothing new: opening the map again sends nothing
    await service.refresh();
    expect(run).toHaveBeenCalledTimes(1);
    expect(service.decide()).toBe("fresh");
  });

  it("no practice / AI off: no call", async () => {
    const a = make({ events: [] });
    await a.service.refresh();
    expect(a.run).not.toHaveBeenCalled();
    expect(a.service.decide()).toBe("no-practice");
    const b = make({ ready: false });
    await b.service.refresh();
    expect(b.run).not.toHaveBeenCalled();
    expect(b.service.decide()).toBe("ai-off");
  });

  it("at most 3 notes a day", async () => {
    const note: GrammarNote = { text: "x", basedOn: new Date(NOW.getTime() - 3600_000).toISOString(), at: NOW.toISOString(), day: localDayOf(NOW), count: NOTES_PER_DAY };
    const { service, run } = make({ note });
    await service.refresh();
    expect(run).not.toHaveBeenCalled();
    expect(service.decide()).toBe("capped");
    // a new day resets the count
    const old = make({ note: { ...note, day: "2026-12-05" } });
    await old.service.refresh();
    expect(old.note()!.count).toBe(1);
  });

  it("a failure keeps the old note and isn't retried until newer practice", async () => {
    const prev: GrammarNote = { text: "old", basedOn: "2026-12-01T00:00:00.000Z", at: "2026-12-01T00:00:00.000Z", day: "2026-12-01", count: 1 };
    const { service, run, events, note } = make({ note: prev, fail: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await service.refresh();
    expect(note()).toBe(prev);
    expect(service.failed()).toBe(true);
    await service.refresh();
    expect(run).toHaveBeenCalledTimes(1);
    events.push(ev(0));
    expect(service.failed()).toBe(false);
    expect(service.decide()).toBe("write");
    spy.mockRestore();
  });
});

describe("grammar.recentNote", () => {
  it("is a fast task with the Buddy tone and the inputs in the user turn", () => {
    expect(grammarRecentNote.tier).toBe("fast");
    const req = grammarRecentNote.build(
      { sessions: "第 1 次", pace: ["選填空：最近 15 題平均 14 秒"], due: ["基本連接詞"], background: "" },
      { profile: defaultLearnerProfile(), history: [] }
    );
    const sys = req.system.map((b) => b.text).join("\n");
    expect(sys).toContain("學習夥伴");
    expect(sys).toContain("變慢就不要提");
    const user = String(req.messages.at(-1)!.content);
    expect(user).toContain("〔最近練習〕\n第 1 次");
    expect(user).toContain("〔作答速度〕");
    expect(user).toContain("〔學習者背景〕\n（還沒有其他紀錄）");
    expect(grammarRecentNoteUser({ sessions: "s", pace: [], due: [], background: "b" })).toBe("〔最近練習〕\ns\n\n〔學習者背景〕\nb");
  });

  it("parseNote strips fences and quotes", () => {
    expect(parseNote("```\n很好\n```")).toBe("很好");
    expect(parseNote("「很好」")).toBe("很好");
    expect(parseNote("  很好 ")).toBe("很好");
  });
});
