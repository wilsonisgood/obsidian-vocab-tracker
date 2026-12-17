import type { CefrLevel } from "../../../core/model/settings";
import type { AiResult } from "../providers/types";
import { composeRequest } from "./compose";
import type { AiTask, TaskContext } from "./types";

// 「生字集短文」 (規劃書 19 step 5): a continuation scene of the note, using
// the learner's liked words of it. The answer is the passage itself.

export interface NotePassageWord {
  word: string;
  pos: string;
  zh?: string;
}

export interface NotePassageInput {
  title: string;
  // The opening of the note's body (≈1500 chars).
  context: string;
  level: CefrLevel | "";
  words: NotePassageWord[];
}

export const NOTE_PASSAGE_BASE_PROMPT = `你是一位替英文學習者寫短文的作者。學習者正在讀一篇文章，你要「接續這篇文章的故事」，用文章裡的角色與場景，寫一段新的小場景，並把學習者喜歡的字自然地用進去。

規則：
1. 全文用英文寫，不要附翻譯、標題、前言或說明，不要用 code fence 或 # 標題。
2. 〔要用的字〕每個字至少用一次，要照括號裡標的詞性使用，並用 **粗體** 標出（只用 ** **）。字形可以依文法變化（複數、過去式等），但要和原字一眼對得上。不要用粗體標其他字。
3. 其他用字不要超過 B1 程度，句子清楚好讀。
4. 長度大約每個要用的字 15 到 20 個英文字，至少 80 個字。
5. 分段用空行隔開。
6. 不確定的事實不要編造；是故事就照〔文章〕的設定與口吻往下寫。`;

function wordLine(w: NotePassageWord): string {
  const pos = w.pos.trim();
  return `- ${w.word}${pos ? `（${pos}）` : ""}${w.zh ? ` ${w.zh}` : ""}`;
}

function buildUser(input: NotePassageInput): string {
  const n = input.words.length;
  const blocks = [
    `〔文章標題〕${input.title}`,
    `〔文章開頭〕\n${input.context}`,
    `〔CEFR 程度〕${input.level || "未指定"}`,
    `〔要用的字〕共 ${n} 個，約寫 ${Math.max(80, n * 15)}–${Math.max(100, n * 20)} 個英文字\n${input.words.map(wordLine).join("\n")}`,
  ];
  return blocks.join("\n\n");
}

// Tolerant of a fence or a stray heading; the passage stays as text with
// its **bold** and blank-line paragraphs.
export function parseNotePassage(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^\s*```/.test(l) && !/^\s*#{1,6}\s/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const notePassageWrite: AiTask<NotePassageInput, string> = {
  id: "notePassage.write",
  version: 1,
  surface: "note",
  tier: "smart",
  maxTokens: 4096,
  build(input: NotePassageInput, ctx: TaskContext) {
    return composeRequest({
      base: NOTE_PASSAGE_BASE_PROMPT,
      profile: ctx.profile,
      history: [],
      user: buildUser(input),
      tier: "smart",
      maxTokens: 4096,
    });
  },
  parse(r: AiResult): string {
    const out = parseNotePassage(r.text);
    if (!out) throw new Error("empty passage");
    return out;
  },
};
