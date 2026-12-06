import { describe, expect, it } from "vitest";
import type { GoalRecord } from "../../../src/core/goals/model";
import {
  applyGradeToNote,
  buildBrief,
  buildWriteNote,
  countWords,
  extractWork,
  goalIdOfNote,
  latestGrade,
  nextVersionNo,
  parseWriteGrade,
  shortTitle,
  weakTopics,
  writeNoteName,
  type WriteGrade,
} from "../../../src/core/goals/write";

const GOAL: GoalRecord = {
  id: "g1",
  source: "ai",
  text: "寫一封英文信給房東，說明水管壞了",
  title: { en: "Tell landlord", zh: "寫信給房東" },
  sample: [],
  skills: [
    { kind: "grammar", topicId: "present-perfect", why: "說明問題持續多久", level: "base" },
    { kind: "grammar", topicId: "conditionals", why: "", level: "rich" },
    { kind: "grammar", topicId: "passive", why: "x", level: "rich", excluded: true },
    { kind: "vocab", text: "leak", zh: "漏水", example: "" },
  ],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const TITLES: Record<string, string> = { "present-perfect": "現在完成式", conditionals: "條件句" };
const titleOf = (id: string) => TITLES[id];

const grade = (total: number, over: Partial<WriteGrade> = {}): WriteGrade => ({
  scores: { grammar: 20, required: 15, coherence: 12, naturalness: 9, vocabulary: 6 },
  total,
  required: [
    { topicId: "present-perfect", used: true, sentence: "The pipe has leaked for a week.", correct: true, note: "用得自然" },
    { topicId: "conditionals", used: false, sentence: "", correct: false, note: "沒有用到" },
  ],
  corrections: [{ topicId: "conditionals", original: "If you will come", fix: "If you come", reason: "if 子句不用 will", errorTag: "conditional" }],
  best: [{ sentence: "The pipe has leaked for a week.", praise: "時態清楚" }],
  comment: "寫得不錯。",
  ...over,
});
const OPTS = { stamp: "2026-12-06 14:30", titleOf };

describe("write note", () => {
  it("names the file with the day and a clean short title", () => {
    expect(writeNoteName("2026-12-06", GOAL)).toBe("2026-12-06 寫信給房東.md");
    expect(shortTitle({ title: { en: "", zh: "" }, text: 'a/b:c*?"<>|d' })).toBe("a b c d");
    expect(shortTitle({ title: { en: "", zh: "" }, text: "一二三四五六七八九十一二三四五六七八九十廿廿" })).toHaveLength(20);
  });

  it("builds the note: block, task with required patterns, empty work and log", () => {
    const note = buildWriteNote(GOAL, titleOf);
    expect(note).toBe(
      [
        "# 寫寫看：寫信給房東",
        "",
        "```vocab-goal-write",
        "goal: g1",
        "```",
        "",
        "## 任務",
        "",
        "- 目標：寫一封英文信給房東，說明水管壞了",
        "- 建議字數：100–150 字（英文）",
        "- 必用句型：",
        "  - 現在完成式：說明問題持續多久",
        "  - 條件句",
        "",
        "## 我的作品",
        "",
        "",
        "## 批改紀錄",
        "",
      ].join("\n")
    );
    expect(goalIdOfNote(note)).toBe("g1");
    expect(goalIdOfNote("# nothing")).toBeNull();
    expect(extractWork(note)).toBe("");
  });

  it("builds the brief with ids", () => {
    const brief = buildBrief(GOAL, [{ id: "present-perfect", title: "現在完成式", why: "說明" }]);
    expect(brief).toContain("題目：寫一封英文信給房東");
    expect(brief).toContain("- id: present-perfect｜現在完成式｜說明");
  });
});

describe("extractWork", () => {
  it("reads up to the next ## heading, keeping ### inside", () => {
    const t = "# T\n## 我的作品\n\nHello there.\n### note\nmore\n\n## 批改紀錄\nx";
    expect(extractWork(t)).toBe("Hello there.\n### note\nmore");
  });
  it("reads to the end when nothing follows, and gives '' for blank or missing", () => {
    expect(extractWork("## 我的作品\n\nLast line.\n")).toBe("Last line.");
    expect(extractWork("## 我的作品\n   \n\n## 批改紀錄")).toBe("");
    expect(extractWork("# no section")).toBe("");
  });
  it("counts English words", () => {
    expect(countWords("I don't know well-known facts, 2 of them.")).toBe(8);
    expect(countWords("")).toBe(0);
  });
});

describe("applyGradeToNote", () => {
  const WORK = "I have lived here.\n\n  Odd   spacing ## kept\n- bullet";
  const base = (log = "") => `${buildWriteNote(GOAL, titleOf).replace("## 我的作品\n\n\n", `## 我的作品\n\n${WORK}\n\n`)}${log}`;

  it("writes version 1 and leaves the work byte for byte", () => {
    const before = base();
    const after = applyGradeToNote(before, grade(62), OPTS);
    expect(after).toContain("## 批改紀錄\n\n分數：v1 62\n\n### 第 1 版 · 2026-12-06 14:30 · 62 分");
    expect(after).toContain("- ✓ 現在完成式：「The pipe has leaked for a week.」 — 用得自然");
    expect(after).toContain("- ✗ 條件句：（沒用到） — 沒有用到");
    expect(after).toContain("- If you will come → If you come（條件句）：if 子句不用 will");
    expect(after).toContain("<!-- weak: conditionals -->");
    expect(after.slice(0, after.indexOf("## 批改紀錄"))).toBe(before.slice(0, before.indexOf("## 批改紀錄")));
    expect(extractWork(after)).toBe(WORK.trim());
    expect(after.endsWith("\n")).toBe(true);
    expect(nextVersionNo(after)).toBe(2);
    expect(latestGrade(after)).toEqual({ no: 1, score: 62, stamp: "2026-12-06 14:30", weak: ["conditionals"] });
  });

  it("puts version 2 above version 1, keeps v1 verbatim and the score history", () => {
    const v1 = applyGradeToNote(base(), grade(62), OPTS);
    const v1Block = v1.slice(v1.indexOf("### 第 1 版"));
    const v2 = applyGradeToNote(v1, grade(85, { required: [], corrections: [] }), { ...OPTS, stamp: "2026-12-07 09:05" });
    expect(v2).toContain("分數：v1 62 → v2 85");
    expect(v2.indexOf("### 第 2 版")).toBeLessThan(v2.indexOf("### 第 1 版"));
    expect(v2).toContain(v1Block.trimEnd());
    expect(v2.match(/分數：/g)).toHaveLength(1);
    expect(extractWork(v2)).toBe(WORK.trim());
    expect(v2.slice(0, v2.indexOf("## 批改紀錄"))).toBe(v1.slice(0, v1.indexOf("## 批改紀錄")));
    expect(latestGrade(v2)).toEqual({ no: 2, score: 85, stamp: "2026-12-07 09:05", weak: [] });
    const v3 = applyGradeToNote(v2, grade(90), OPTS);
    expect(v3).toContain("分數：v1 62 → v2 85 → v3 90");
  });

  it("adds the section when the note has none, and keeps sections after the log", () => {
    const noLog = "# T\n\n## 我的作品\n\nHi there.\n";
    const a = applyGradeToNote(noLog, grade(70), OPTS);
    expect(a.startsWith(noLog.trimEnd())).toBe(true);
    expect(a).toContain("## 批改紀錄");
    const tail = "# T\n## 批改紀錄\n\n## 附註\nkeep me\n";
    const b = applyGradeToNote(tail, grade(70), OPTS);
    expect(b).toContain("## 附註\nkeep me\n");
    expect(b.indexOf("### 第 1 版")).toBeLessThan(b.indexOf("## 附註"));
  });
});

describe("parseWriteGrade", () => {
  const allowed = new Set(["present-perfect", "conditionals"]);

  it("reads a full answer", () => {
    const g = parseWriteGrade(
      {
        scores: { grammar: 25, required: 20, coherence: 15, naturalness: 10, vocabulary: 8 },
        total: 78,
        required: [{ topicId: "present-perfect", used: true, sentence: " A. ", correct: true, note: "好" }],
        corrections: [{ topicId: "conditionals", original: "a", fix: "b", reason: "c", errorTag: "d" }],
        best: [{ sentence: "Best.", praise: "棒" }],
        comment: "ok",
      },
      allowed
    );
    expect(g.total).toBe(78);
    expect(g.required[0]).toMatchObject({ topicId: "present-perfect", used: true, sentence: "A.", correct: true });
    expect(g.corrections[0].topicId).toBe("conditionals");
    expect(weakTopics(g)).toEqual(["conditionals"]);
  });

  it("fills missing fields and sums the scores when total is missing", () => {
    const g = parseWriteGrade({ scores: { grammar: 20, required: 10 } }, allowed);
    expect(g).toMatchObject({ total: 30, required: [], corrections: [], best: [], comment: "" });
    expect(g.scores).toEqual({ grammar: 20, required: 10, coherence: 0, naturalness: 0, vocabulary: 0 });
  });

  it("clamps scores and a used=false item has no sentence and is not correct", () => {
    const g = parseWriteGrade(
      { scores: { grammar: 99 }, total: 140, required: [{ topicId: "conditionals", used: false, sentence: "x", correct: true, note: "" }] },
      allowed
    );
    expect(g.scores.grammar).toBe(30);
    expect(g.total).toBe(100);
    expect(g.required[0]).toMatchObject({ sentence: "", correct: false });
  });

  it("drops an unknown topicId but keeps the item", () => {
    const g = parseWriteGrade(
      {
        total: 50,
        required: [{ topicId: "nope", used: true, sentence: "s", correct: false, note: "n" }],
        corrections: [{ topicId: "also-nope", original: "a", fix: "b", reason: "", errorTag: "" }],
      },
      allowed
    );
    expect(g.required[0].topicId).toBe("");
    expect(g.corrections[0].topicId).toBe("");
    expect(weakTopics(g)).toEqual([]);
  });

  it("keeps at most 8 corrections and 2 best, skipping empty ones", () => {
    const corrections = Array.from({ length: 12 }, (_, i) => ({ topicId: "", original: `o${i}`, fix: `f${i}`, reason: "", errorTag: "" }));
    corrections.unshift({ topicId: "", original: "", fix: "", reason: "", errorTag: "" });
    const g = parseWriteGrade({ total: 1, corrections, best: [{ sentence: "a", praise: "" }, { sentence: "", praise: "" }, { sentence: "b", praise: "" }, { sentence: "c", praise: "" }] }, allowed);
    expect(g.corrections).toHaveLength(8);
    expect(g.corrections[0].original).toBe("o0");
    expect(g.best.map((b) => b.sentence)).toEqual(["a", "b"]);
  });

  it("rejects an answer with no scores at all", () => {
    expect(() => parseWriteGrade("nope", allowed)).toThrow();
    expect(() => parseWriteGrade({ comment: "x" }, allowed)).toThrow();
  });
});
