import type { AiResult, JsonSchema } from "../providers/types";
import { composeRequest } from "./compose";
import { structuredJson } from "./family";
import { WARM_TONE } from "./tone";
import type { AiTask, TaskContext } from "./types";

// goal.stages (規劃書 18 §3-A): splits a goal into stages of about a week
// each, ≤ 5 per round, from the learner's placement, daily time and how
// the last round went. Smart tier. The raw answer goes through
// core/goals/stagePlan.ts (parseStagePlan) in GoalService, which drops every
// id and word that isn't in the lists.

export interface GoalStagesInput {
  goal: {
    text: string;
    title: string;
    // The goal's own grammar topics (goal.plan) and phrases.
    topicIds: string[];
    phrases: string[];
  };
  // 1 = first round.
  round: number;
  // CEFR level setting, "" = unset.
  level: string;
  // placementSummary() text.
  placement: string;
  // 「A1 約 800 字」 lines, from estimateKnown.
  knownEstimate: string[];
  dailyMinutes: number;
  // Measured minutes per day; null = no record.
  actualMinutes: number | null;
  // The round before: title + the learner's 「這週的量」 answer.
  lastRound: { title: string; feedback?: "tooMuch" | "right" | "tooLittle" }[];
  // candidateLines(): `A2：word, word…` per level.
  candidates: string[];
  // polyPromptList() lines (level 1–2), cached.
  poly: string;
  // catalogPromptList(), cached.
  catalog: string;
  status: { mastered: string[]; learning: string[]; due: string[] };
  background: string;
}

const FEEDBACK_ZH = { tooMuch: "太多", right: "剛好", tooLittle: "太少" } as const;

export const GOAL_STAGES_PROMPT = `你是學生的英文學習夥伴 Buddy，幫他把一個英文目標拆成一個個「大約一週」的小階段，一步一步走到目標。
〔目標〕是他想寫或想說的東西，附上目標原本需要的文法主題和片語；〔起點檢測〕是他的程度；〔每天時間〕是他願意花的分鐘數；
〔上一輪〕是前一輪各階段，和他回答的「這週的量」；〔候選單字〕是他還沒學過的字，依 CEFR 級別分行；
〔多義詞清單〕每行 \`id — 單字：意思\`；〔文法主題清單〕每行一個主題，id 在最前面；〔文法狀態〕列出已掌握、學習中、待複習的主題 id。

${WARM_TONE}

1. 判斷〔目標〕是不是一個英文學習目標（寫作、口說、考試、日常使用都算）。不是的話，只在 reject 寫一句話說明原因，其他欄位給空字串或空陣列。是的話 reject 給空字串。
2. 拆成最多 5 個階段（stages），每個階段約一週（days 填 3–14，沒特別理由就 7），一個接著一個，由容易到困難。
   大小依他的程度、〔每天時間〕和〔上一輪〕的回答調整：上一輪「太多」就減量，「太少」就加量，「剛好」維持；第一輪沒有回答時照每天時間。
   有〔實際每天時間〕時，以它為準。做不完是正常的，不要設計得很滿。
3. 每個階段：
   - title：階段名稱，8 字內，像「我的一天」。
   - canDo：學完能…（繁體中文一句，不含「學完能」三個字），要具體、做得到，例如「說早上做了什麼」。
   - words：新單字，只能從〔候選單字〕挑，小寫原形，跟這個階段的主題有關。
   - senseIds：常用多義詞的字義，只能用〔多義詞清單〕的 id。
   - topicIds：文法主題，只能用〔文法主題清單〕的 id。
   - work：這個階段的作品：一個「寫寫看」的題目（繁體中文一句），是這個階段學到的東西寫成 3–8 句的一篇短文。
   每個階段至少要有一項練習；不需要的項目給空陣列。
4. 每週份量參考（依〔每天時間〕調整，時間少就取小的）：
   - 新單字 40–70 個（每天 6–10 個）。
   - 常用多義詞：一週 5 個字的 1 級字義。
   - 文法：一週約 1 關，2–3 個主題；優先學習中和待複習的，其次是已掌握主題的下一步。
   - 作品：1 篇，3–8 句。
5. 目標原本的文法主題和片語要分散排進各階段，不要全擠在同一個；片語如果是單字就放進 words（要在候選單字裡），否則在 work 的題目裡帶到。
   最後一個階段的作品就是這個目標本身（他原本想寫或想說的東西）。
6. note：給他的話（80–150 字），說明這一輪怎麼排、為什麼這樣排；有上一輪的回答就提一下你怎麼調整。沒有的資料不要編造。
7. 中文用繁體中文（台灣用語）。不要引用書籍、電影或歌詞。只輸出符合 schema 的 JSON。`;

export const GOAL_STAGES_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["reject", "note", "stages"],
  properties: {
    reject: { type: "string", description: "不是英文學習目標時的一句原因；是的話給空字串" },
    note: { type: "string" },
    stages: {
      type: "array",
      description: "最多 5 個階段，由容易到困難",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "canDo", "days", "words", "senseIds", "topicIds", "work"],
        properties: {
          title: { type: "string" },
          canDo: { type: "string" },
          days: { type: "number" },
          words: { type: "array", items: { type: "string" } },
          senseIds: { type: "array", items: { type: "string" } },
          topicIds: { type: "array", items: { type: "string" } },
          work: { type: "string" },
        },
      },
    },
  },
};

export function goalStagesUser(input: GoalStagesInput): string {
  const list = (ids: string[]) => (ids.length ? ids.join(", ") : "（無）");
  const parts = [
    `〔目標〕${input.goal.text.trim()}${input.goal.title ? `（${input.goal.title}）` : ""}\n目標原本的文法主題：${list(input.goal.topicIds)}\n目標原本的片語：${list(input.goal.phrases)}`,
    `〔第幾輪〕${input.round}`,
    `〔自述程度〕${input.level || "未指定（當作 A2）"}`,
    `〔起點檢測〕\n${input.placement.trim() || "（沒有）"}${input.knownEstimate.length ? `\n各級估計認得：${input.knownEstimate.join("；")}` : ""}`,
    `〔每天時間〕${input.dailyMinutes} 分鐘${input.actualMinutes !== null ? `\n〔實際每天時間〕約 ${Math.round(input.actualMinutes)} 分鐘` : ""}`,
  ];
  if (input.lastRound.length) {
    parts.push(`〔上一輪〕\n${input.lastRound.map((s) => `${s.title}：${s.feedback ? FEEDBACK_ZH[s.feedback] : "（沒回答）"}`).join("\n")}`);
  }
  parts.push(`〔候選單字〕\n${input.candidates.length ? input.candidates.join("\n") : "（沒有）"}`);
  parts.push(`〔文法狀態〕\n已掌握：${list(input.status.mastered)}\n學習中：${list(input.status.learning)}\n待複習：${list(input.status.due)}`);
  parts.push(`〔學習者背景〕\n${input.background.trim() || "（還沒有其他紀錄）"}`);
  return parts.join("\n\n");
}

export const goalStages: AiTask<GoalStagesInput, unknown> = {
  id: "goal.stages",
  version: 1,
  surface: "grammar",
  tier: "smart",
  maxTokens: 8192,
  answerChars: () => 0,
  build(input: GoalStagesInput, ctx: TaskContext) {
    return composeRequest({
      base: GOAL_STAGES_PROMPT,
      cached: [`〔文法主題清單〕\n${input.catalog}`, `〔多義詞清單〕\n${input.poly}`],
      profile: ctx.profile,
      history: [],
      user: goalStagesUser(input),
      tier: "smart",
      maxTokens: goalStages.maxTokens,
      output: { name: "goal_stages", schema: GOAL_STAGES_SCHEMA },
    });
  },
  // The raw JSON; parseStagePlan (core/goals/stagePlan.ts) validates it.
  parse(r: AiResult): unknown {
    return structuredJson(r);
  },
};
