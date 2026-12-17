import { describe, expect, it } from "vitest";
import { chapterViews, groupByStage, recentLikedWords, recentRange, stageLine, storyChapters, storyReportLines } from "../../../src/core/learner/storyWeek";
import { renderReportFile } from "../../../src/core/learner/reportMarkdown";
import { buildReport } from "../../../src/core/learner/report";
import { PART_STORY, reportPart } from "../../../src/core/learner/reportSections";

const fms: Record<string, Record<string, unknown>> = {
  "b/ch2.md": { "rf-source": "story", book: "Alice", episode: 2, title: "The Pool" },
  "b/ch1.md": { "rf-source": "story", book: "Alice", episode: "1", title: "Down" },
  "n/plain.md": { title: "x" },
};
const fm = (p: string) => fms[p];
const v = (day: string, path: string) => ({ day, path, title: path });
const ev = (id: string, n: number) =>
  Array.from({ length: n }, () => ({ track: "vocab" as const, focus: { kind: "word" as const, id }, result: "correct" as const }));

describe("storyChapters", () => {
  it("keeps only rf-source story, dedupes, sorts by first day then episode", () => {
    const out = storyChapters([v("2026-12-10", "b/ch2.md"), v("2026-12-10", "n/plain.md"), v("2026-12-10", "b/ch1.md"), v("2026-12-09", "b/ch2.md")], fm);
    expect(out.map((c) => c.path)).toEqual(["b/ch2.md", "b/ch1.md"]);
    expect(out[0].firstDay).toBe("2026-12-09");
    const same = storyChapters([v("2026-12-10", "b/ch2.md"), v("2026-12-10", "b/ch1.md")], fm);
    expect(same.map((c) => c.episode)).toEqual(["1", "2"]);
  });
});

describe("stages", () => {
  const words = [{ id: "a", word: "kettle" }, { id: "b", word: "seal" }, { id: "c", word: "whistle" }, { id: "a", word: "kettle" }];
  const counts = new Map([["a", 3], ["b", 4]]);
  it("groups by stage, deduped", () => {
    const s = groupByStage(words, counts);
    expect(s[2]).toEqual(["kettle", "seal"]);
    expect(s[0]).toEqual(["whistle"]);
    expect(stageLine(s)).toBe("第 2 階：kettle、seal · 還沒答對：whistle");
  });
});

describe("recentLikedWords", () => {
  const chapters = storyChapters([v("2026-12-10", "b/ch1.md"), v("2026-12-12", "b/ch2.md")], fm).reverse();
  const liked = (p: string) => (p === "b/ch1.md" ? [{ id: "a", word: "Kettle" }, { id: "b", word: "seal" }] : [{ id: "c", word: "kettle" }, { id: "d", word: "owl" }]);
  it("skips mature, dedupes, newest chapter first, caps", () => {
    const events = [...ev("b", 5), ...ev("a", 4)];
    expect(recentLikedWords(chapters, liked, events, 10)).toEqual(["kettle", "owl"]);
    expect(recentLikedWords(chapters, liked, [], 3)).toEqual(["kettle", "owl", "seal"]);
  });
  it("range is 7 days inclusive", () => {
    expect(recentRange("2026-12-17")).toEqual({ from: "2026-12-11", to: "2026-12-17" });
  });
});

describe("report block", () => {
  const chapters = storyChapters([v("2026-12-10", "b/ch1.md")], fm);
  const views = chapterViews(chapters, () => [{ id: "a", word: "kettle" }, { id: "c", word: "whistle" }], ev("a", 3));
  it("renders and reads back through reportSections", () => {
    expect(storyReportLines([])).toEqual([]);
    const data = buildReport({ level: "B1", asks: [], wordTouches: [], reading: [], events: [], reviews: [], vocab: [], grammarMastered: 0 }, { from: "2026-12-07", to: "2026-12-13" }, { from: "2026-11-30", to: "2026-12-06" });
    const text = renderReportFile(data, { key: "2026-W50", story: views });
    const part = reportPart(text, PART_STORY);
    expect(part).toContain("- **Alice Ch.1 Down**");
    expect(part).toContain("第 2 階：kettle · 還沒答對：whistle");
    expect(reportPart(renderReportFile(data, { key: "2026-W50" }), PART_STORY)).toBe("");
  });
});
