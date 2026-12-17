import type { PracticeKind } from "../../../core/model/practice";
import type { AiResult } from "../providers/types";
import { composeRequest } from "./compose";
import type { AiTask, TaskContext } from "./types";

// 「錯題解釋」 (規劃書 19 §1.5): written only when the learner opens that
// mistake in the 錯題區, and kept on the question afterwards.

export interface MistakeExplainInput {
  kind: PracticeKind;
  // The question sentence (____ for the blank); for 拼句 the original sentence.
  text: string;
  options: string[];
  correct: string;
  // What the learner picked (拼句: the order they built); "" when unknown.
  given: string;
  // 「我是猜的」: it was right, but marked as a guess.
  guessed: boolean;
}

export const MISTAKE_EXPLAIN_MAX_CHARS = 120;

export const MISTAKE_EXPLAIN_BASE_PROMPT = `你是一位英文老師，學習者做錯（或猜對）了一題，要你用繁體中文簡短解釋。

規則：
1. 說明「為什麼正確答案對」，以及「學習者選的那個在這句為什麼不行」。拼句題改說學習者排的順序哪裡不自然、原句為什麼這樣排。
2. 學習者標了「我是猜的」時，只說正確答案為什麼對，並提醒一個辨認的線索。
3. 不超過 ${MISTAKE_EXPLAIN_MAX_CHARS} 個字，直接寫解釋，不要重複題目、不要前言、不要標題或 code fence。
4. 句子裡的英文保留原文，不確定的事不要編造。`;

function buildUser(i: MistakeExplainInput): string {
  const blocks = [`〔題型〕${i.kind === "scramble" ? "拼句（把打散的字排回原句）" : i.kind}`, `〔題目〕${i.text}`];
  if (i.options.length) blocks.push(`〔選項〕${i.options.join(" / ")}`);
  blocks.push(`〔正確答案〕${i.correct}`);
  if (i.guessed) blocks.push("〔學習者〕答對了，但標了「我是猜的」");
  else blocks.push(`〔學習者${i.kind === "scramble" ? "排的順序" : "選的"}〕${i.given || "（沒有紀錄）"}`);
  return blocks.join("\n");
}

// Tolerant of a fence or a stray heading.
export function parseMistakeExplain(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^\s*```/.test(l) && !/^\s*#{1,6}\s/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const mistakeExplain: AiTask<MistakeExplainInput, string> = {
  id: "mistake.explain",
  version: 1,
  surface: "grammar",
  tier: "fast",
  maxTokens: 512,
  build(input: MistakeExplainInput, ctx: TaskContext) {
    return composeRequest({
      base: MISTAKE_EXPLAIN_BASE_PROMPT,
      profile: ctx.profile,
      history: [],
      user: buildUser(input),
      tier: "fast",
      maxTokens: 512,
    });
  },
  parse(r: AiResult): string {
    const out = parseMistakeExplain(r.text);
    if (!out) throw new Error("empty explanation");
    return out;
  },
};
