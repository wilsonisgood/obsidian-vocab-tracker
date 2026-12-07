import { BUDDY_MEMORY_KINDS, type BuddyMemory, type BuddyMemoryKind } from "../model/learner";
import { PART_ADVICE, PART_ANALYSIS, PART_FOCUS, PART_LETTER, PART_LEVEL_TABLE, PART_OLD_ADVICE, PART_TRY, reportPart } from "./reportSections";

// What the learning buddy knows about the learner (規劃書 15 §7). Pure: the
// service hands in LearnerModel.snapshot() (structurally typed here, since
// core/** can't import services) and the newest report's Markdown.

export const BUDDY_REPORT_SECTION_MAX = 3000;
export const BUDDY_REPORT_SECTIONS = [
  PART_LETTER,
  PART_LEVEL_TABLE,
  PART_ADVICE,
  PART_FOCUS,
  PART_TRY,
  PART_OLD_ADVICE,
  PART_ANALYSIS,
] as const;

export interface BuddySnapshot {
  level: string;
  vocab: { total: number; learning: number; mature: number; due: number };
  grammar: { started: number; mastered: number; due: number };
  poly: { practisedSenses: number; weakSenses: number };
  weak: Array<{ focus: { kind: string; id: string }; track: string; wrong: number; commonGiven?: string }>;
}

function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : text;
}

// The body of one named section of a report note — either layout.
export function reportSection(markdown: string, name: string): string {
  return reportPart(markdown, name);
}

function snapshotLines(s: BuddySnapshot): string[] {
  const out: string[] = [];
  if (s.level) out.push(`- 目前設定的程度：${s.level}`);
  if (s.vocab.total > 0) {
    out.push(`- 單字：共 ${s.vocab.total} 個，學習中 ${s.vocab.learning} 個、已熟悉 ${s.vocab.mature} 個，${s.vocab.due} 個等著複習`);
  }
  if (s.grammar.started > 0 || s.grammar.mastered > 0) {
    out.push(`- 文法：開始練了 ${s.grammar.started} 個主題，已掌握 ${s.grammar.mastered} 個，${s.grammar.due} 個等著複習`);
  }
  if (s.poly.practisedSenses > 0) {
    out.push(`- 多義字：練過 ${s.poly.practisedSenses} 個意思，其中 ${s.poly.weakSenses} 個還不太穩`);
  }
  if (s.weak.length) {
    out.push("- 最近比較卡住的地方：");
    for (const w of s.weak) {
      const given = w.commonGiven ? `，常選成「${w.commonGiven}」` : "";
      out.push(`  - ${w.focus.id}（${w.track}）：最近錯 ${w.wrong} 次${given}`);
    }
  }
  return out;
}

const MEMORY_LABEL: Record<BuddyMemoryKind, string> = { motivation: "學習動機", likes: "喜歡的話題", surprise: "對小驚喜的喜好", stress: "壓力與感受" };

function memoryLines(m: BuddyMemory | undefined): string[] {
  if (!m) return [];
  const out: string[] = [];
  for (const kind of BUDDY_MEMORY_KINDS) {
    const texts = m.notes.filter((n) => n.kind === kind).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((n) => n.text);
    if (texts.length) out.push(`- ${MEMORY_LABEL[kind]}：${texts.join("；")}`);
  }
  return out;
}

// "" when there is nothing to say yet.
// `recent`: recentDiscussions() lines — what the learner asked the AI lately.
// `memory`: 規劃書 18 P3 長期記憶 notes (any order; shown oldest to newest).
// `goals`: goalsContextText() — the 【目前的目標】 block; omitted by callers that do not need it.
export function buddyContext(snapshot: BuddySnapshot, latestReport?: string, recent: readonly string[] = [], memory: BuddyMemory | undefined = undefined, goals?: string): string {
  const blocks: string[] = [];
  const remembered = memoryLines(memory);
  if (remembered.length) blocks.push(`〔記得的事〕\n${remembered.join("\n")}`);
  const lines = snapshotLines(snapshot);
  if (lines.length) blocks.push(`【學習紀錄摘要】\n${lines.join("\n")}`);
  if (goals?.trim()) blocks.push(goals.trim());
  if (recent.length) blocks.push(`【最近跟 AI 討論過的內容（新到舊；問題、選取文字與段落原文，不含 AI 的回答）】\n${recent.join("\n")}`);
  if (latestReport?.trim()) {
    for (const name of BUDDY_REPORT_SECTIONS) {
      const body = reportSection(latestReport, name);
      if (body) blocks.push(`【最新學習報告：${name}】\n${clip(body, BUDDY_REPORT_SECTION_MAX)}`);
    }
  }
  return blocks.join("\n\n");
}
