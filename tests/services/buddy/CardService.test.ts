import { describe, expect, it, vi } from "vitest";
import type { TopicLogEntry } from "../../../src/core/learner/topicLog";
import type { TopicCard } from "../../../src/core/model/learner";
import { buddyCard, buddyCardUser, parseUnderstanding } from "../../../src/services/ai/tasks/buddyCard";
import { CardService, type CardServiceDeps } from "../../../src/services/buddy/CardService";

const NOW = new Date("2026-12-10T08:00:00.000Z");
const entry = (i: number, id: string): TopicLogEntry => ({
  at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), threadId: `t${i}`, start: 0, notePath: `n${i}.md`, refs: [{ kind: "word", id }], topics: [`話題${i}`],
});

function make(opts: { log?: TopicLogEntry[]; cards?: TopicCard[]; fail?: string[]; ready?: boolean; text?: string } = {}) {
  const log = opts.log ?? [];
  let cards = opts.cards ?? [];
  const calls: string[] = [];
  const inputs: unknown[] = [];
  const run = vi.fn(async (_t: unknown, input: { title: string }) => {
    calls.push(input.title);
    inputs.push(input);
    if (opts.fail?.includes(input.title)) throw new Error("boom");
    return { text: opts.text ?? `「${input.title}」你抓到重點了。`, usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain", taskId: "buddy.card", taskVersion: 1 };
  });
  const deps: CardServiceDeps = {
    ai: { run, cancel: () => {} } as unknown as CardServiceDeps["ai"],
    learner: {
      topicLog: () => log,
      topicCards: () => cards,
      upsertTopicCard: (c) => (cards = [...cards.filter((x) => x.key !== c.key), c]),
    },
    goals: () => [],
    label: (k) => k.replace("word:", ""),
    aiReady: () => opts.ready ?? true,
    readNoteSection: async (p) => (p === "n1.md" ? "收穫：went 是 go 的過去式" : undefined),
    clock: () => NOW,
  };
  return { svc: new CardService(deps), cards: () => cards, calls, inputs, run };
}
const wordLog = (id: string, n: number, from = 1) => Array.from({ length: n }, (_, i) => entry(from + i, id));

describe("CardService", () => {
  it("rewrite stores the understanding and basedOn = entries", async () => {
    const m = make({ log: wordLog("a", 3) });
    await m.svc.rewrite("word:a");
    expect(m.cards()[0]).toMatchObject({ key: "word:a", basedOn: 3, understanding: "「a」你抓到重點了。", updatedAt: NOW.toISOString() });
    const input = m.inputs[0] as { harvests: string[] };
    expect(input.harvests).toHaveLength(3);
    expect(input.harvests[0]).toContain("went 是 go 的過去式"); // note section included
    expect(input.harvests[1]).not.toContain("went"); // missing section: topics only
    expect(m.svc.views()[0].needsRewrite).toBe(false);
  });
  it("rewriteDue only does needsRewrite cards, at most 3, skips hidden", async () => {
    const log = [...wordLog("a", 3, 1), ...wordLog("b", 3, 10), ...wordLog("c", 3, 20), ...wordLog("d", 3, 30), ...wordLog("e", 3, 40), ...wordLog("f", 2, 50)];
    const m = make({ log, cards: [{ key: "word:e", hidden: true, updatedAt: "2026-12-01T00:00:00.000Z" }] });
    const done = await m.svc.rewriteDue();
    expect(done).toHaveLength(3);
    expect(m.run).toHaveBeenCalledTimes(3);
    expect(m.calls).not.toContain("e");
    expect(m.calls).not.toContain("f");
    expect((await m.svc.rewriteDue(10)).length).toBe(1); // the 4th (d); e hidden, f too few
  });
  it("rewriteDue survives a failing card and keeps the old understanding", async () => {
    const m = make({ log: [...wordLog("a", 3, 1), ...wordLog("b", 3, 10)], fail: ["a"], cards: [{ key: "word:a", understanding: "舊的", basedOn: 0, updatedAt: "2026-12-01T00:00:00.000Z" }] });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await m.svc.rewriteDue()).toEqual(["word:b"]);
    err.mockRestore();
    expect(m.cards().find((c) => c.key === "word:a")?.understanding).toBe("舊的");
    await expect(m.svc.rewrite("word:a")).rejects.toThrow();
  });
  it("rewriteDue does nothing when the AI is off", async () => {
    const m = make({ log: wordLog("a", 3), ready: false });
    expect(await m.svc.rewriteDue()).toEqual([]);
    expect(m.run).not.toHaveBeenCalled();
  });
  it("rename, hide, merge keep other fields and move updatedAt forward", () => {
    const m = make({ log: [...wordLog("a", 2, 1), ...wordLog("b", 2, 10)], cards: [{ key: "word:a", understanding: "懂", updatedAt: "2027-01-01T00:00:00.000Z" }] });
    m.svc.rename("word:a", " 新名 ");
    let a = m.cards().find((c) => c.key === "word:a")!;
    expect(a).toMatchObject({ title: "新名", understanding: "懂" });
    expect(Date.parse(a.updatedAt)).toBeGreaterThan(Date.parse("2027-01-01T00:00:00.000Z"));
    m.svc.rename("word:a", "  ");
    expect(m.cards().find((c) => c.key === "word:a")!.title).toBeUndefined();
    m.svc.hide("word:b", true);
    expect(m.cards().find((c) => c.key === "word:b")!.hidden).toBe(true);
    m.svc.hide("word:b", false);
    expect(m.cards().find((c) => c.key === "word:b")!.hidden).toBeUndefined();
    expect(m.svc.merge("word:a", "word:b")).toBe(true);
    a = m.cards().find((c) => c.key === "word:a")!;
    expect(a.mergedInto).toBe("word:b");
    const v = m.svc.views();
    expect(v).toHaveLength(1);
    expect(v[0].entries).toHaveLength(4);
  });
  it("merge refuses itself and loops, and follows an existing merge", () => {
    const m = make({ log: [...wordLog("a", 1, 1), ...wordLog("b", 1, 10), ...wordLog("c", 1, 20)] });
    expect(m.svc.merge("word:a", "word:a")).toBe(false);
    expect(m.svc.merge("word:a", "word:b")).toBe(true);
    expect(m.svc.merge("word:b", "word:a")).toBe(false); // a → b already, so b → a would loop
    expect(m.svc.merge("word:c", "word:a")).toBe(true); // lands on b
    expect(m.cards().find((c) => c.key === "word:c")!.mergedInto).toBe("word:b");
  });
});

describe("buddy.card task", () => {
  it("parses fences, quotes and clamps to 120 chars", () => {
    expect(parseUnderstanding("```\n你好\n```")).toBe("你好");
    expect(parseUnderstanding("「你好」")).toBe("你好");
    expect(parseUnderstanding("字".repeat(300))).toHaveLength(120);
  });
  it("is a fast buddy task using the warm tone, with the previous understanding", () => {
    expect(buddyCard).toMatchObject({ id: "buddy.card", tier: "fast", surface: "buddy" });
    const u = buddyCardUser({ title: "T", harvests: ["h1", "h2"], previous: "舊" });
    expect(u).toContain("〔上次的理解〕\n舊");
    expect(buddyCardUser({ title: "T", harvests: ["h"] })).not.toContain("上次");
  });
});
