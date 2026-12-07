import type { AiResult, JsonSchema } from "../providers/types";
import { composeRequest } from "./compose";
import { structuredJson } from "./family";
import { WARM_TONE } from "./tone";
import { goalStages } from "./goalStages";
import { goalRecap } from "./goalRecap";
import type { AiTask, TaskContext } from "./types";

// goal.plan (規劃書 17 §4.1): turns an English writing / speaking task into
// the skills it needs — grammar topics (base / rich / precise) and phrases —
// plus a sample and a note from Buddy. Smart tier, once per goal. The raw
// answer goes through core/goals/parse.ts (parseGoalPlan) in GoalService,
// which checks every topic id against the catalog.

export interface GoalPlanInput {
  goal: string;
  // CEFR level setting, "" = unset.
  level: string;
  // catalogPromptList(): one `id — title（pattern）` line per topic.
  catalog: string;
  status: { mastered: string[]; learning: string[]; due: string[] };
  // buddyContext() text; "" when there's nothing.
  background: string;
  // 各題型的平均作答時間 lines.
  pace: string[];
  // A preset goal: the topics it starts from.
  seedTopics?: string[];
}

export const GOAL_PLAN_PROMPT = `你是學生的英文學習夥伴 Buddy，幫他規劃「完成一個英文表達任務，下一步可以加強哪些寫法」。
〔目標〕是他想寫或想說的東西；〔學習者背景〕是他的學習紀錄；〔文法狀態〕列出已掌握、學習中、待複習的主題 id；
〔文法主題清單〕每行一個主題，id 在最前面。

${WARM_TONE}

1. 判斷〔目標〕是不是一個英文寫作或口說任務。不是的話，只在 reject 寫一句話說明原因，其他欄位給空字串或空陣列。是的話 reject 給空字串。
2. 從〔文法主題清單〕挑主題（topics），只能用清單裡的 id，每個附 why（在這個目標裡用來做什麼，繁體中文 25 字內）和 kind：
   - base：他已經掌握、這篇會用到的寫法，當骨架。只能從〔文法狀態〕的已掌握裡挑；before、after 給空字串。
   - rich（讓文章更豐富）或 precise（讓文章更精準）：這次要加強的 2–4 個。挑「比他現在再進一步」的寫法：
     優先學習中、待複習的，其次是他已掌握主題的下一步；不要挑難度跳太多的。
     每個附 before（他現在可能會這樣寫的一句英文）和 after（用了這個寫法之後的一句）。
   有〔建議主題〕時，以那幾個主題為主。
3. 寫一段 80–120 字的英文範例（sample）：用 base 當骨架，把加強的寫法自然地用進去，內容具體，難度是他努力一下寫得出來的程度。
   每一句標出要上色的片段（marks）和它的主題 id；片段要一字不差地出現在那一句裡。
4. 挑 4–8 個這個目標常用的詞彙或搭配（phrases），附繁體中文意思和一句例句（優先用範文裡的句子）。
5. 寫一段給他的話（buddy，80–150 字）：先說他已經會的、這篇的骨架其實已經有了，再說這次加強的寫法會讓文章怎麼變好，
   最後建議從哪一個開始。他實際卡過的地方可以具體提一次；沒有的資料不要編造。〔作答速度〕只當熟悉度的參考，變慢不要提。
6. basis：列出你參考了哪些紀錄（2–4 項，每項 30 字內）。
7. title_en 是目標的一句英文短標題，title_zh 是 12 字內的中文短標題。
8. 中文用繁體中文（台灣用語）。範文和詞彙全部原創，不要引用書籍、電影或歌詞。只輸出符合 schema 的 JSON。`;

export const GOAL_PLAN_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["reject", "title_en", "title_zh", "topics", "sample", "phrases", "buddy", "basis"],
  properties: {
    reject: { type: "string", description: "不是英文表達任務時的一句原因；是的話給空字串" },
    title_en: { type: "string" },
    title_zh: { type: "string" },
    topics: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "why", "kind", "before", "after"],
        properties: {
          id: { type: "string", description: "〔文法主題清單〕裡的主題 id" },
          why: { type: "string" },
          kind: { type: "string", enum: ["base", "rich", "precise"] },
          before: { type: "string" },
          after: { type: "string" },
        },
      },
    },
    sample: {
      type: "array",
      description: "範文，一句一項",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "marks"],
        properties: {
          en: { type: "string" },
          marks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "topicId"],
              properties: { text: { type: "string" }, topicId: { type: "string" } },
            },
          },
        },
      },
    },
    phrases: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "zh", "example"],
        properties: { text: { type: "string" }, zh: { type: "string" }, example: { type: "string" } },
      },
    },
    buddy: { type: "string" },
    basis: { type: "array", items: { type: "string" } },
  },
};

export function goalPlanUser(input: GoalPlanInput): string {
  const list = (ids: string[]) => (ids.length ? ids.join(", ") : "（無）");
  const parts = [
    `〔目標〕${input.goal.trim()}`,
    `〔自述程度〕${input.level || "未指定（當作 A2）"}`,
    `〔文法狀態〕\n已掌握：${list(input.status.mastered)}\n學習中：${list(input.status.learning)}\n待複習：${list(input.status.due)}`,
  ];
  if (input.seedTopics?.length) parts.push(`〔建議主題〕${input.seedTopics.join(", ")}`);
  if (input.pace.length) parts.push(`〔作答速度〕\n${input.pace.join("\n")}`);
  parts.push(`〔學習者背景〕\n${input.background.trim() || "（還沒有其他紀錄）"}`);
  return parts.join("\n\n");
}

export const goalPlan: AiTask<GoalPlanInput, unknown> = {
  id: "goal.plan",
  version: 1,
  surface: "grammar",
  tier: "smart",
  maxTokens: 8192,
  answerChars: () => 0,
  build(input: GoalPlanInput, ctx: TaskContext) {
    return composeRequest({
      base: GOAL_PLAN_PROMPT,
      cached: [`〔文法主題清單〕\n${input.catalog}`],
      profile: ctx.profile,
      history: [],
      user: goalPlanUser(input),
      tier: "smart",
      maxTokens: goalPlan.maxTokens,
      output: { name: "goal_plan", schema: GOAL_PLAN_SCHEMA },
    });
  },
  // The raw JSON; parseGoalPlan (core/goals/parse.ts) validates it with the
  // learner's statuses, which this task doesn't have.
  parse(r: AiResult): unknown {
    return structuredJson(r);
  },
};

export const GOAL_TASKS = [goalPlan, goalStages, goalRecap];
