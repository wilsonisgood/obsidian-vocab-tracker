import type { AiResult } from "../providers/types";
import { composeRequest } from "./compose";
import { WARM_TONE } from "./tone";
import type { AiTask } from "./types";

// 「你現在的理解」 on a knowledge card (規劃書 18 §6.2 ③): Buddy rewrites a
// short read of where the learner is on one knowledge point, from the
// harvests of the chats that touched it. Fast tier; CardService calls it only
// when 3 new harvests have piled up.

export const CARD_UNDERSTANDING_MAX = 120;

export interface BuddyCardInput {
  title: string;
  // One block per harvest, oldest first: date, topics, the 「這次的收穫」 text.
  harvests: string[];
  // The earlier understanding, to build on; may be empty.
  previous?: string;
}

export const BUDDY_CARD_PROMPT = `你是學生的英文學習夥伴 Buddy。〔知識點〕是他最近在學的一個重點，〔收穫〕是他每次和你聊過、練過之後整理下來的紀錄。

${WARM_TONE}

寫一段「你現在對這個知識點的理解」給他看，兩三句、不超過 ${CARD_UNDERSTANDING_MAX} 字：
1. 先說他已經抓到什麼（引用收穫裡真的出現的例子）。
2. 再說還常搞混或卡住的地方；如果收穫裡看不出卡點，就不要編。
3. 有〔上次的理解〕時，在它的基礎上更新，不要重複同樣的話。
用繁體中文（台灣用語），英文例句保留英文。不要用「達標、考核、落後、必須」這類有壓力的字。只輸出這段話本身，不要標題、前言或引號。`;

export function buddyCardUser(input: BuddyCardInput): string {
  const parts = [`〔知識點〕\n${input.title}`, `〔收穫〕\n${input.harvests.join("\n\n")}`];
  if (input.previous?.trim()) parts.push(`〔上次的理解〕\n${input.previous.trim()}`);
  return parts.join("\n\n");
}

// Strips a code fence / wrapping quotes and clamps to the card's length.
export function parseUnderstanding(text: string): string {
  let s = text.trim();
  const fence = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(s);
  if (fence) s = fence[1].trim();
  s = s.replace(/^[「"“](.*)[」"”]$/s, "$1").trim();
  if (s.length > CARD_UNDERSTANDING_MAX) s = s.slice(0, CARD_UNDERSTANDING_MAX - 1).trimEnd() + "…";
  return s;
}

export const buddyCard: AiTask<BuddyCardInput, string> = {
  id: "buddy.card",
  version: 1,
  surface: "buddy",
  tier: "fast",
  maxTokens: 600,
  build(input, ctx) {
    return composeRequest({
      base: BUDDY_CARD_PROMPT,
      profile: ctx.profile,
      history: [],
      user: buddyCardUser(input),
      tier: "fast",
      maxTokens: 600,
    });
  },
  parse(r: AiResult): string {
    return parseUnderstanding(r.text);
  },
};

export const BUDDY_CARD_TASKS = [buddyCard];
