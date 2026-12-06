import type { AiResult } from "../providers/types";
import { composeRequest } from "./compose";
import { WARM_TONE } from "./tone";
import type { AiTask, TaskContext } from "./types";

// 最近練習的 Buddy 的話 (規劃書 17 §4.4): a short note after the learner's
// latest grammar practice. Fast tier; GrammarNoteService only calls it when
// there's an answer newer than the last note, at most 3 times a day.

export interface GrammarRecentNoteInput {
  // 〔最近練習〕: one block per session (time, topics, counts, wrong picks).
  sessions: string;
  // 各題型的平均作答時間 lines; may be empty.
  pace: string[];
  // Topics waiting for review, titles.
  due: string[];
  // buddyContext() text; "" when there's nothing.
  background: string;
}

export const GRAMMAR_RECENT_NOTE_PROMPT = `你是學生的英文學習夥伴 Buddy。〔最近練習〕是他最近 3 次文法練習的明細（時間、主題、題數、對幾題、答錯時選了什麼）；〔學習者背景〕是他的學習紀錄。

${WARM_TONE}

寫一段 100–160 字的話給他，像朋友看完他的練習紀錄後隨口說的：
1. 先說看得到的進步，引用實際數字或主題，不要空泛地稱讚。
2. 挑一個最值得注意的卡點，用他實際錯的例子說明（例如他常把哪個寫成哪個），給一個下次練習時可以想一下的小提示。
3. 最後建議下一步可以練什麼（可以提到待複習的主題）。
〔作答速度〕只是熟悉度的參考：變快、變穩可以順口提一句；變慢就不要提，不准用「太慢、要加快、超時」這類字眼，也不要用速度判斷學會了沒有。
不要列清單，不要用「達標、考核、必須」這類有壓力的字。用繁體中文（台灣用語），英文例句保留英文。只輸出這段話本身，不要標題、前言或引號。`;

export function grammarRecentNoteUser(input: GrammarRecentNoteInput): string {
  const parts = [`〔最近練習〕\n${input.sessions}`];
  if (input.due.length) parts.push(`〔待複習的主題〕\n${input.due.join("、")}`);
  if (input.pace.length) parts.push(`〔作答速度〕\n${input.pace.join("\n")}`);
  parts.push(`〔學習者背景〕\n${input.background.trim() || "（還沒有其他紀錄）"}`);
  return parts.join("\n\n");
}

export const grammarRecentNote: AiTask<GrammarRecentNoteInput, string> = {
  id: "grammar.recentNote",
  version: 1,
  surface: "grammar",
  tier: "fast",
  maxTokens: 1024,
  build(input: GrammarRecentNoteInput, ctx: TaskContext) {
    return composeRequest({
      base: GRAMMAR_RECENT_NOTE_PROMPT,
      profile: ctx.profile,
      history: [],
      user: grammarRecentNoteUser(input),
      tier: "fast",
      maxTokens: 1024,
    });
  },
  parse(r: AiResult): string {
    return parseNote(r.text);
  },
};

// Strips a wrapping code fence / quotes and surrounding blank lines.
export function parseNote(text: string): string {
  let s = text.trim();
  const fence = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(s);
  if (fence) s = fence[1].trim();
  s = s.replace(/^[「"“](.*)[」"”]$/s, "$1").trim();
  return s;
}

export const GRAMMAR_NOTE_TASKS = [grammarRecentNote];
