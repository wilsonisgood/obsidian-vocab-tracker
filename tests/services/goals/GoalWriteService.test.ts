import { describe, expect, it, vi } from "vitest";
import type { GoalRecord } from "../../../src/core/goals/model";
import { extractWork, latestGrade } from "../../../src/core/goals/write";
import { GoalWriteService } from "../../../src/services/goals/GoalWriteService";

const GOAL: GoalRecord = {
  id: "g1",
  source: "ai",
  text: "寫信給房東",
  title: { en: "", zh: "寫信給房東" },
  sample: [],
  skills: [{ kind: "grammar", topicId: "past-simple", why: "", level: "base" }],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const ANSWER = (total: number) => ({
  scores: { grammar: 20, required: 15, coherence: 10, naturalness: 8, vocabulary: 5 },
  total,
  required: [{ topicId: "past-simple", used: true, sentence: "It broke.", correct: false, note: "n" }],
  corrections: [{ topicId: "past-simple", original: "It break", fix: "It broke", reason: "r", errorTag: "t" }],
  best: [],
  comment: "c",
});

function make(answers: unknown[], aiOn = true) {
  const files = new Map<string, string>();
  const queue = [...answers];
  const run = vi.fn(async () => ({ text: JSON.stringify(queue.shift()), usage: { input: 0, output: 0 }, model: "m", stop: "end", transport: "plain" }));
  const recordWriting = vi.fn();
  const svc = new GoalWriteService({
    ai: { run, cancel: () => {} } as never,
    aiReady: () => aiOn,
    vault: {
      exists: (p) => files.has(p),
      create: async (p, c) => void files.set(p, c),
      process: async (p, fn) => void files.set(p, fn(files.get(p) ?? "")),
      read: async (p) => files.get(p) ?? null,
      list: (f) => [...files.keys()].filter((p) => p.startsWith(`${f}/`)),
    },
    folder: () => "vocab-list/Goals",
    goals: { get: (id) => (id === "g1" ? GOAL : undefined), recordWriting },
    topicTitle: () => "過去簡單式",
    now: () => new Date(2026, 11, 6, 14, 30),
  });
  return { svc, files, run, recordWriting };
}

describe("GoalWriteService", () => {
  it("creates the note once and reopens the same one", async () => {
    const { svc, files } = make([]);
    const a = await svc.openOrCreate("g1");
    expect(a).toBe("vocab-list/Goals/2026-12-06 寫信給房東.md");
    expect(files.get(a!)).toContain("goal: g1");
    expect(await svc.openOrCreate("g1")).toBe(a);
    expect(files.size).toBe(1);
    expect(await svc.openOrCreate("gone")).toBeNull();
  });

  it("won't grade an empty work or with AI off", async () => {
    const m = make([ANSWER(70)]);
    const path = (await m.svc.openOrCreate("g1"))!;
    expect(await m.svc.submit(path)).toBe("empty");
    expect(m.run).not.toHaveBeenCalled();
    const off = make([], false);
    expect(await off.svc.submit(await off.svc.openOrCreate("g1").then((p) => p!))).toBe("no-ai");
  });

  it("grades, writes back without touching the work, and keeps every version", async () => {
    const { svc, files, run, recordWriting } = make([ANSWER(60), ANSWER(82)]);
    const path = (await svc.openOrCreate("g1"))!;
    files.set(path, files.get(path)!.replace("## 我的作品\n\n\n", "## 我的作品\n\nIt break yesterday.\n\n"));
    const before = files.get(path)!;
    expect(await svc.submit(path)).toBe("graded");
    // The task book (goal + required topic id) and the work reach the AI.
    expect(JSON.stringify(run.mock.calls[0])).toContain("past-simple");
    expect(extractWork(files.get(path)!)).toBe("It break yesterday.");
    expect(files.get(path)!.slice(0, files.get(path)!.indexOf("## 批改紀錄"))).toBe(before.slice(0, before.indexOf("## 批改紀錄")));
    expect(latestGrade(files.get(path)!)).toMatchObject({ no: 1, score: 60, weak: ["past-simple"] });
    expect(recordWriting).toHaveBeenLastCalledWith("g1", expect.objectContaining({ notePath: path, score: 60 }));
    expect(await svc.submit(path)).toBe("graded");
    expect(files.get(path)).toContain("分數：v1 60 → v2 82");
    expect(extractWork(files.get(path)!)).toBe("It break yesterday.");
  });

  it("fails without touching the note when the answer is unreadable", async () => {
    const { svc, files } = make([{ nope: true }]);
    const path = (await svc.openOrCreate("g1"))!;
    files.set(path, files.get(path)!.replace("## 我的作品\n\n\n", "## 我的作品\n\nHi.\n\n"));
    const before = files.get(path);
    expect(await svc.submit(path)).toBe("failed");
    expect(files.get(path)).toBe(before);
    expect(svc.isBusy(path)).toBe(false);
  });
});
