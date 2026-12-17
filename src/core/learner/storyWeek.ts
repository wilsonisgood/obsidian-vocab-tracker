import type { LearnEvent, ReadingVisit } from "../model/learner";
import { PART_STORY } from "./reportSections";
import { correctCounts, passageStage } from "../reading/passage";

// 規劃書 19 §1.8 (step 7): the story chapters read in a period and how far the
// liked words in them have come — for the weekly report and the diary's
// preferred words. Pure. Reading-Feed's own "which paragraph" isn't known to
// VT, so only chapters are listed.

// A word is "still new" (diary-priority) below this many correct answers.
export const MATURE_CORRECT = 5;

export interface StoryChapter {
  path: string;
  book: string;
  episode: string;
  title: string;
  firstDay: string;
}

export interface LikedWord {
  id: string;
  word: string;
}

export interface StoryChapterView extends StoryChapter {
  // Index = stage (0 = no correct answer yet … 5), words in given order.
  stages: string[][];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

// Visits → distinct story chapters (`rf-source: story`), by first day read then episode then path.
export function storyChapters(
  visits: readonly Pick<ReadingVisit, "day" | "path" | "title">[],
  frontmatterOf: (path: string) => Record<string, unknown> | undefined
): StoryChapter[] {
  const out = new Map<string, StoryChapter>();
  for (const v of visits) {
    const fm = frontmatterOf(v.path);
    if (str(fm?.["rf-source"]) !== "story") continue;
    const prev = out.get(v.path);
    if (prev) {
      if (v.day < prev.firstDay) prev.firstDay = v.day;
      continue;
    }
    out.set(v.path, {
      path: v.path,
      book: str(fm?.book),
      episode: str(fm?.episode),
      title: str(fm?.title) || v.title || baseName(v.path),
      firstDay: v.day,
    });
  }
  const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : Number.POSITIVE_INFINITY);
  return [...out.values()].sort(
    (a, b) => a.firstDay.localeCompare(b.firstDay) || num(a.episode) - num(b.episode) || a.path.localeCompare(b.path)
  );
}

// Words by stage (0–5) from all-time correct counts.
export function groupByStage(words: readonly LikedWord[], counts: ReadonlyMap<string, number>): string[][] {
  const stages: string[][] = [[], [], [], [], [], []];
  const seen = new Set<string>();
  for (const w of words) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    stages[passageStage(counts.get(w.id) ?? 0)].push(w.word);
  }
  return stages;
}

export function chapterViews(
  chapters: readonly StoryChapter[],
  likedOf: (path: string) => readonly LikedWord[],
  events: readonly Pick<LearnEvent, "track" | "focus" | "result">[]
): StoryChapterView[] {
  const ids = new Set<string>();
  const words = chapters.map((c) => likedOf(c.path));
  for (const ws of words) for (const w of ws) ids.add(w.id);
  const counts = correctCounts(events, ids);
  return chapters.map((c, i) => ({ ...c, stages: groupByStage(words[i], counts) }));
}

export function chapterLabel(c: Pick<StoryChapter, "book" | "episode" | "title">): string {
  const ch = c.episode ? `Ch.${c.episode}` : "";
  return [c.book, ch, c.title].filter(Boolean).join(" ");
}

// "第 3 階：kettle、seal · 還沒答對：whistle" (stage 1…5 first, then 0); "" when no liked words.
export function stageLine(stages: readonly string[][]): string {
  const parts: string[] = [];
  for (let s = 1; s <= 5; s++) if (stages[s]?.length) parts.push(`第 ${s} 階：${stages[s].join("、")}`);
  if (stages[0]?.length) parts.push(`還沒答對：${stages[0].join("、")}`);
  return parts.join(" · ");
}

export const STORY_HEADING = PART_STORY;

// The report block (inside a callout, "#### " heading); [] when nothing was read.
export function storyReportLines(views: readonly StoryChapterView[]): string[] {
  if (!views.length) return [];
  const out = [`#### ${STORY_HEADING}`, ""];
  for (const v of views) {
    out.push(`- **${chapterLabel(v)}**`);
    const line = stageLine(v.stages);
    if (line) out.push(`  - ${line}`);
  }
  out.push("");
  return out;
}

// Diary: liked words from chapters read in the last `days` days (ending at `day`),
// not yet mature (< MATURE_CORRECT correct), newest chapter first, deduped.
export function recentLikedWords(
  chaptersNewestFirst: readonly StoryChapter[],
  likedOf: (path: string) => readonly LikedWord[],
  events: readonly Pick<LearnEvent, "track" | "focus" | "result">[],
  limit: number
): string[] {
  const ids = new Set<string>();
  for (const c of chaptersNewestFirst) for (const w of likedOf(c.path)) ids.add(w.id);
  const counts = correctCounts(events, ids);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of chaptersNewestFirst) {
    for (const w of likedOf(c.path)) {
      const key = w.word.toLowerCase();
      if (seen.has(key) || (counts.get(w.id) ?? 0) >= MATURE_CORRECT) continue;
      seen.add(key);
      out.push(w.word);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function shiftDayStr(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

// Day range for "the last 7 days" ending at `day` (inclusive).
export function recentRange(day: string, days = 7): { from: string; to: string } {
  return { from: shiftDayStr(day, -(days - 1)), to: day };
}
