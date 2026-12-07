import type { AiResult, JsonSchema } from "../providers/types";
import { composeRequest } from "./compose";
import { structuredJson } from "./family";
import { WARM_TONE } from "./tone";
import type { AiTask, TaskContext } from "./types";

// goal.recap (規劃書 18 §3-G): when a stage is finished, Buddy writes a short
// recap of the week (what the learner did, which knowledge point moved
// forward, one line about the next stage). When it was the last stage of a
// round, the same answer also carries a round review with encouragement.
// Fast tier; the answer is only clipped by GoalService, never validated.

export interface GoalRecapInput {
  goal: { text: string; title: string };
  stage: { title: string; canDo: string; feedback?: "tooMuch" | "right" | "tooLittle" };
  // The practice record of this stage (words, grammar, the work).
  practices: string;
  // The knowledge points met this week (規劃書 18 §6); "" when none.
  cards: string;
  // The learner's answer to 「這週的量」; passed through as text.
  feedback?: string;
  // The stage after this one, when there is one.
  next?: { title: string; canDo: string };
  // Present = this was the last stage of the round: also write the round review.
  round?: { n: number; stages: { title: string; recap?: string }[] };
  background?: string;
}

export interface GoalRecapOutput {
  recap: string;
  // "" unless the input had `round`.
  roundRecap: string;
}

export const RECAP_MAX = 200;

const FEEDBACK_ZH = { tooMuch: "太多", right: "剛好", tooLittle: "太少" } as const;

export const GOAL_RECAP_PROMPT = `你是學生的英文學習夥伴 Buddy，他剛完成目標裡的一個小階段，你要幫他寫一段這個階段的小結。
〔目標〕是他想寫或想說的東西；〔這個階段〕是剛結束的階段；〔練習紀錄〕是他這週實際做的練習；
〔碰過的知識點〕是這週整理過的知識點；〔這週的量〕是他覺得這週份量的回答；〔下一階段〕是接著要做的。

${WARM_TONE}

1. recap：這週的小結，繁體中文（台灣用語），200 字內，用「你」稱呼他。內容：這週做了什麼、哪個知識點有進步（引用〔練習紀錄〕或〔碰過的知識點〕裡真的有的東西）、有下一階段的話最後用一句話帶到它。
   沒有資料的部分就不要提，不要編造；練習做得少也不要責備，只說看得到的部分，並給一個做得到的小方向。
2. 〔整輪回顧〕只在輸入有「整輪回顧」時才寫：roundRecap 是整輪（各階段）的回顧加鼓勵，200 字內，說這一輪走過哪些地方、哪裡最有進步，最後提醒可以排下一輪。沒有「整輪回顧」時 roundRecap 給空字串。
3. 不要用「達標、考核、落後、不及格」這類字眼。不要引用書籍、電影或歌詞。只輸出符合 schema 的 JSON。`;

export const GOAL_RECAP_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["recap", "roundRecap"],
  properties: {
    recap: { type: "string", description: "這個階段的小結，200 字內" },
    roundRecap: { type: "string", description: "整輪回顧與鼓勵，200 字內；沒有整輪回顧時給空字串" },
  },
};

export function goalRecapUser(input: GoalRecapInput): string {
  const fb = input.stage.feedback ? FEEDBACK_ZH[input.stage.feedback] : input.feedback;
  const parts = [
    `〔目標〕${input.goal.text.trim()}${input.goal.title ? `（${input.goal.title}）` : ""}`,
    `〔這個階段〕${input.stage.title}：學完能${input.stage.canDo}`,
    `〔練習紀錄〕\n${input.practices.trim() || "（沒有紀錄）"}`,
    `〔碰過的知識點〕\n${input.cards.trim() || "（沒有）"}`,
  ];
  if (fb) parts.push(`〔這週的量〕${fb}`);
  parts.push(`〔下一階段〕${input.next ? `${input.next.title}：${input.next.canDo}` : "（沒有）"}`);
  if (input.round) {
    parts.push(`〔整輪回顧〕這是第 ${input.round.n} 輪的最後一個階段，請同時寫 roundRecap。各階段：\n${input.round.stages.map((s) => `${s.title}${s.recap ? `：${s.recap}` : ""}`).join("\n")}`);
  }
  if (input.background?.trim()) parts.push(`〔學習者背景〕\n${input.background.trim()}`);
  return parts.join("\n\n");
}

export const goalRecap: AiTask<GoalRecapInput, GoalRecapOutput> = {
  id: "goal.recap",
  version: 1,
  surface: "grammar",
  tier: "fast",
  maxTokens: 1024,
  answerChars: () => 0,
  build(input: GoalRecapInput, ctx: TaskContext) {
    return composeRequest({
      base: GOAL_RECAP_PROMPT,
      cached: [],
      profile: ctx.profile,
      history: [],
      user: goalRecapUser(input),
      tier: "fast",
      maxTokens: goalRecap.maxTokens,
      output: { name: "goal_recap", schema: GOAL_RECAP_SCHEMA },
    });
  },
  parse(r: AiResult): GoalRecapOutput {
    const o = structuredJson(r) as { recap?: unknown; roundRecap?: unknown } | null;
    const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
    return { recap: s(o?.recap), roundRecap: s(o?.roundRecap) };
  },
};
