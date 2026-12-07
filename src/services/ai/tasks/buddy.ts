import type { I18nKey } from "../../../core/i18n";
import { renderTemplate } from "../../../core/text/template";
import type { AiResult } from "../providers/types";
import { composeRequest } from "./compose";
import { WARM_TONE } from "./tone";
import type { AiTask, TaskContext } from "./types";

// Learning-buddy conversation (規劃書 15 §7). One thread per conversation;
// every quick topic is a task, and free typing is buddy.custom. The
// learner's background (LearnerModel summary + newest report) rides in the
// cached system block, so a long conversation re-reads it from cache.

export interface BuddyInput {
  // buddyContext() text; "" when there is nothing to say yet.
  context: string;
  question?: string;
  selection?: string;
  // 聊聊最近讀的: shareBrief() of what was picked; "" when nothing was.
  share?: string;
  // 聊聊最近讀的: this round's way of asking (SHARE_STYLES).
  shareStyle?: string;
  // The note paragraph a picked word came from.
  sourceTitle?: string;
  sourceParagraph?: string;
  // 規劃書 18 P2: formatQuestion() of the practice question being asked about.
  practice?: string;
  // navPromptList() of where 〔帶你去〕 may send the learner.
  nav?: string;
  // The 〔這輪可以加一點：X〕 hint; set only when the program decided to.
  surprise?: string;
  // 18b U2: where the learner is (TurnContext.place); shown as 〔你現在在〕.
  place?: string;
}

export const BUDDY_BASE_PROMPT = `你是學生的英文學習夥伴，陪他聊英文怎麼學、看他寫的英文、一起想接下來可以怎麼走。

${WARM_TONE}

規則：
1. 依學生的程度調整說法；學生要求用某個程度（A1–C2）的英文對話時就照做，用英文時在需要處補中文。
2. 預設用繁體中文（台灣用語），英文例句保留英文；〔學習者設定〕指定了其他回答語言時，以它為準。
3. 〔學習者背景〕是他的學習紀錄，只在有幫助時自然地引用，沒有的資料不要編造，也不要把數字整串念一遍。
4. 像聊天一樣回答，不要寫成長篇報告；一次給一兩個做得到的方向就好，結尾可以問他一個小問題，讓對話繼續。
5. 學生貼上自己寫的英文時，這是他的練習，不是要被評分：先說做得好的地方，再用原句舉例說哪裡可以更自然、為什麼。
6. 如果上一輪是你把他最近讀過的一段文字或一個字丟給他、請他說說理解，他接著的回覆就是他的理解：先溫暖地肯定他抓到的部分，再自然地補充或修正，順便帶一個道地的用法或例句，不要像在打分數。
7. 每次回答的最後，另起一行輸出三個可以接著聊的話題，格式固定為：〔接著聊〕話題一｜話題二｜話題三
   每個話題 14 個中文字以內，輕鬆有趣、適合當按鈕文字、跟這一輪的內容相關；這一行是給介面用的，正文裡不要提到它。
8. 帶你去：只有輸入裡有〔可以去的地方〕清單時才用。你建議他去練習某個地方時，才自然地帶（不是每次），在正文後另起一行輸出：〔帶你去〕id｜id，最多 3 個，id 只能照抄清單裡的，不能自己編。正文裡不要提到這一行。
9. 表情：可以順手挑一個符合當下氣氛的 emoji（答對了 🎉、說累了 🍵、聊詩 📜），另起一行輸出：〔表情〕🍵，只放一個 emoji；覺得不需要就不要給。
10. 小驚喜：只有輸入裡有〔這輪可以加一點：X〕時才加，放在正文最後一小段，照提示的種類和要求；其他時候絕對不加。
11. 標記行都放在正文後面，順序固定：〔表情〕→〔帶你去〕→〔接著聊〕，〔接著聊〕永遠是最後一行。
12. 〔你現在在〕是他打開 Buddy 時所在的頁面。他說「這個文法」「這個字」「這一頁」時指的就是它；問題跟那頁無關時不用提。
13. 背景裡的【目前的目標】是他訂的目標和進度。被問到目標、進度、接下來練什麼、階段太重時，根據它回答（說得出階段、第幾天、哪類練習做了多少），需要時用〔帶你去〕帶他去練或去目標頁；還沒有目標時，邀請他到「文法地圖與我的目標」訂一個。`;

const SELECTION_HEADER = `{{#selection}}〔選取的文字〕
{{selection}}

{{/selection}}`;

// The question being asked about may not be answered yet.
const Q_RULE = `請看〔這一題〕。如果狀態是「還沒作答」，只給提示，不給答案，也不要把選項排除到只剩一個；已作答後才完整講解。\n`;

const EXTRA = `{{#question}}〔學生補充〕
{{question}}
{{/question}}`;

export const BUDDY_TEMPLATES = {
  grammar: `${SELECTION_HEADER}任務：聊聊文法怎麼學
依他的程度和最近卡住的地方，分享文法適合怎麼學（例如怎麼看例句、怎麼練、先學哪一類），舉一兩個具體的例子。
${EXTRA}`,

  writing: `${SELECTION_HEADER}任務：想多寫一點英文
推薦適合他程度的寫作題目和寫的方式（例如幾句話的日記、改寫一段讀過的文章），給一個可以現在就試試的小題目。
${EXTRA}`,

  review: `${SELECTION_HEADER}任務：一起看看我寫的
{{#writing}}〔我寫的英文〕
{{writing}}

{{/writing}}{{^writing}}（學生還沒有貼上英文，請親切地邀請他把想一起看的英文貼上來。）

{{/writing}}一起看看哪裡可以更好、為什麼：先說做得好的地方，再挑最值得調整的幾處，引用原句，給更自然的寫法並簡短說明原因。最後整理他常出現的小習慣（這只是這次對話裡的觀察，不會記成學習紀錄）。`,

  level: `${SELECTION_HEADER}任務：我最近走到哪了
依他的學習紀錄，聊聊他現在大約走到哪裡、哪些地方已經很穩，以及往下一步可以補什麼。資料不夠時就坦白說，不要硬猜。
${EXTRA}`,

  reading: `${SELECTION_HEADER}任務：找點東西來讀
推薦適合他程度的閱讀材料類型（例如分級讀物、新聞、部落格、故事），說明為什麼適合、怎麼讀比較輕鬆，不要編造具體的書名或網址。
${EXTRA}`,

  plan: `${SELECTION_HEADER}任務：聊聊接下來怎麼學
一起想接下來幾週可以怎麼安排：每天大概花多少時間、先專注哪一兩件事，並留一點彈性。
${EXTRA}`,

  share: `任務：聊聊最近讀的
{{#share}}〔他最近讀到的〕
{{share}}

你像一個好奇的朋友，把上面這個丟給他。{{#shareStyle}}這次的問法：{{shareStyle}}。{{/shareStyle}}
{{#sourceParagraph}}這個字出自「{{sourceTitle}}」的這一段：
{{sourceParagraph}}
可以用那段的上下文出題（例如這個字在這句裡是什麼意思、換個字還說得通嗎、這段主旨是什麼），問法可以更豐富。
{{/sourceParagraph}}
先不要給解釋或答案，等他回答；一次只問一個問題，開場用一兩句話就好。
不要用固定的開場句（例如每次都「我覺得 X 很有趣，因為…」），每次用不同的口氣和切入點。
{{/share}}{{^share}}（目前找不到他最近讀過的東西。）請像好奇的朋友一樣，親切地邀請他聊聊最近讀了什麼、有沒有遇到想聊的字或句子。
{{/share}}`,

  custom: `${SELECTION_HEADER}〔學生說〕
{{question}}

接著前面的對話回答。`,

  "q.extend": `任務：這題還能怎麼延伸
${Q_RULE}針對〔這一題〕的重點，帶他往外延伸一兩步（相關的用法、類似的句型、容易一起搞混的地方），舉具體例子。
${EXTRA}`,

  "q.why": `任務：為什麼這樣錯
${Q_RULE}說明〔這一題〕的錯誤選項或他的答案為什麼不對、正確的想法是什麼；還沒作答時，只給思考方向的提示，不說哪個選項對。
${EXTRA}`,

  "q.more": `任務：換個情境再出一題
${Q_RULE}依〔這一題〕考的重點，換一個不同的情境出一題新的小題目（附選項或請他自己造句），先不要給答案，等他回答。
${EXTRA}`,

  "q.common": `任務：這個用法常見嗎
${Q_RULE}說明〔這一題〕裡的字或用法在日常英文有多常見、什麼場合用（口語或書面、有沒有更常聽到的說法），簡短有例句。
${EXTRA}`,
} as const;

export type BuddyKind = keyof typeof BUDDY_TEMPLATES;

// Blocks around the task text: the practice question first, then the
// go-to list and the surprise hint after it.
function withBlocks(user: string, input: BuddyInput): string {
  const before = (input.practice?.trim() ? `〔這一題〕\n${input.practice.trim()}\n\n` : "") + (input.place?.trim() ? `〔你現在在〕\n${input.place.trim()}\n\n` : "");
  const after = [
    input.nav?.trim() ? `〔可以去的地方〕\n${input.nav.trim()}` : "",
    input.surprise?.trim() ?? "",
  ].filter(Boolean);
  return before + user + (after.length ? `\n\n${after.join("\n\n")}` : "");
}

function buddyTask(id: BuddyKind, label?: AiTask<BuddyInput>["label"]): AiTask<BuddyInput, string> {
  const task: AiTask<BuddyInput, string> = {
    id: `buddy.${id}`,
    version: 1,
    surface: "buddy",
    tier: "smart",
    // Headroom for adaptive thinking; the prompt keeps the answer short.
    maxTokens: 4096,
    ...(label ? { label } : {}),
    build(input: BuddyInput, ctx: TaskContext) {
      const slots = {
        selection: input.selection?.trim(),
        question: input.question?.trim(),
        share: input.share?.trim(),
        shareStyle: input.shareStyle?.trim(),
        sourceTitle: input.sourceTitle?.trim(),
        sourceParagraph: input.sourceParagraph?.trim(),
        // 一起看看我寫的: the pasted English is the question text, or the selection.
        writing: id === "review" ? [input.question?.trim(), input.selection?.trim()].filter(Boolean).join("\n\n") : undefined,
      };
      // For review the text sits in 〔我寫的英文〕; don't repeat it twice.
      const text =
        id === "review"
          ? renderTemplate(BUDDY_TEMPLATES.review, { writing: slots.writing })
          : renderTemplate(BUDDY_TEMPLATES[id], slots);
      const user = withBlocks(text, input);
      return composeRequest({
        base: BUDDY_BASE_PROMPT,
        cached: input.context.trim() ? [`〔學習者背景〕\n${input.context.trim()}`] : [],
        profile: ctx.profile,
        history: ctx.history,
        user,
        tier: task.tier,
        maxTokens: task.maxTokens,
      });
    },
    parse(r: AiResult): string {
      return r.text;
    },
  };
  return task;
}

export const buddyGrammar = buddyTask("grammar", "ai.task.buddy.grammar");
export const buddyWriting = buddyTask("writing", "ai.task.buddy.writing");
export const buddyReview = buddyTask("review", "ai.task.buddy.review");
export const buddyLevel = buddyTask("level", "ai.task.buddy.level");
export const buddyReading = buddyTask("reading", "ai.task.buddy.reading");
export const buddyShare = buddyTask("share", "ai.task.buddy.share");
export const buddyPlan = buddyTask("plan", "ai.task.buddy.plan");
// No label: free typing from the composer.
export const buddyCustom = buddyTask("custom");

// 規劃書 18 P2 問這一題: the four quick questions on a practice question.
export const buddyQExtend = buddyTask("q.extend", "ai.task.buddy.q.extend");
export const buddyQWhy = buddyTask("q.why", "ai.task.buddy.q.why");
export const buddyQMore = buddyTask("q.more", "ai.task.buddy.q.more");
export const buddyQCommon = buddyTask("q.common", "ai.task.buddy.q.common");

export const BUDDY_TASKS = [
  buddyShare, buddyGrammar, buddyWriting, buddyReview, buddyLevel, buddyReading, buddyPlan, buddyCustom,
  buddyQExtend, buddyQWhy, buddyQMore, buddyQCommon,
];

// ── 對話整理的「這次的收穫」 (buddy.digest) ──

export interface BuddyDigestInput {
  // digestConversation(): 你／Buddy lines of the groups being tidied.
  conversation: string;
  // 規劃書 18 P2: the knowledge points it may pick from (`id — label` lines);
  // without it the knowledge column is left out.
  refs?: string;
}

export const BUDDY_DIGEST_PROMPT = `你在幫學生整理一段英文學習對話的收穫。對話裡「（…）」括號的內容是介面按鈕的說明，不是學生說的話。
只輸出 JSON（不要程式碼區塊、不要其他文字），格式：
{"topics":["…"],"corrections":[{"yours":"…","better":"…","why":"…"}],"understandings":[{"subject":"…","yours":"…","ok":true,"feedback":"…"}],"words":["…"],"memory":[{"kind":"motivation","text":"…"}]}
規則：
1. topics：2 到 3 個這段對話聊到的主題（英文單字、專有名詞或簡短中文），給標題用。
2. corrections：學生自己寫的英文有哪些句子可以更自然；yours 引用原句，better 是更自然的寫法，why 用幾個關鍵詞說明原因（如「過去式、介系詞」）。學生沒寫英文就給空陣列，不要編造。
3. understandings：Buddy（學習夥伴）請學生說出理解的字或段落；subject 是那個字，yours 是學生的理解，ok 表示大致正確，feedback 一句補充。沒有就給空陣列。
4. words：對話中聊到的英文單字（原形、小寫），最多 12 個。
5. memory：學生在對話裡「自己說出」的學習動機（motivation，例如為了旅行、考試）、喜歡的話題（likes）、對小驚喜（笑話、名言、詩詞、歌曲）的喜好（surprise）、對學習壓力的感受（stress）。kind 只能是這四個英文字之一；text 是繁體中文一句話，30 字以內，用第三人稱事實，不加評語。對話裡沒有明確說到就給空陣列，不要猜、不要編造。
6. 只根據對話內容，沒有的就給空陣列，不要編造。`;

// Appended when the plugin hands over a knowledge-point list.
export const BUDDY_DIGEST_KNOWLEDGE = `
7. 另外多一欄 "knowledge":["…"]（加在 JSON 最後）：這段對話碰到〔知識點清單〕裡的哪些知識點，只能照抄清單裡的 id，最多 8 個；沒碰到就給空陣列，不要自己編 id。`;

export const buddyDigest: AiTask<BuddyDigestInput, string> = {
  id: "buddy.digest",
  version: 1,
  surface: "buddy",
  tier: "fast",
  maxTokens: 1500,
  build(input, ctx) {
    return composeRequest({
      base: input.refs?.trim() ? BUDDY_DIGEST_PROMPT + BUDDY_DIGEST_KNOWLEDGE : BUDDY_DIGEST_PROMPT,
      profile: ctx.profile,
      history: [],
      user: `〔對話〕\n${input.conversation}` + (input.refs?.trim() ? `\n\n〔知識點清單〕\n${input.refs.trim()}` : ""),
      tier: "fast",
      maxTokens: 1500,
    });
  },
  parse(r: AiResult): string {
    return r.text;
  },
};

// ── 跟 Buddy 改目標 (規劃書 18 P3 §6, goal.adjust) ──

export interface GoalAdjustInput {
  // goalAdjustContext(): the goal and its stages, one block per stage.
  goal: string;
  // What the learner said.
  say: string;
  // `id — title（pattern）` lines the topicIds may come from.
  catalog: string;
}

export const GOAL_ADJUST_PROMPT = `你是學生的英文學習夥伴 Buddy。學生在看自己目標的階段計畫，想跟你討論怎麼調整。
〔目標〕列出目標和各階段（id、標題、學完能…、天數、練習、是否已開始）；〔學生說〕是他的話；〔文法主題清單〕每行一個主題，id 在最前面。

${WARM_TONE}

只輸出 JSON（不要程式碼區塊、不要其他文字），格式：
{"reply":"…","changes":[{"stageId":"…","title":"…","canDo":"…","days":7,"addWords":["…"],"removeWords":["…"],"topicIds":["…"]}]}
規則：
1. reply：用一兩句話回他，說明你打算怎麼調整、為什麼；他只是閒聊或沒有要改的就只回話，changes 給空陣列。
2. changes 只能改「還沒開始」的階段（標記為「未開始」的）；已開始或已完成的階段不能動，他要求時在 reply 溫和說明為什麼先不動。
3. 每個 change 的 stageId 照抄〔目標〕裡的 id；其他欄位只放要改的（沒要改就整個省略）：
   title 階段名稱 8 字內；canDo 繁體中文一句；days 3–14；addWords／removeWords 小寫英文單字；topicIds 是這個階段「改成」的文法主題，只能用清單裡的 id。
4. 他說「太重」就減量（少幾個字、少一個主題、多幾天）；說想先學某個情境就把那個情境的內容換進未開始的階段。不要整個計畫重來。
5. 中文用繁體中文（台灣用語）。`;

export const goalAdjust: AiTask<GoalAdjustInput, string> = {
  id: "goal.adjust",
  version: 1,
  surface: "buddy",
  tier: "fast",
  maxTokens: 1500,
  build(input, ctx) {
    return composeRequest({
      base: GOAL_ADJUST_PROMPT,
      cached: input.catalog.trim() ? [`〔文法主題清單〕\n${input.catalog.trim()}`] : [],
      profile: ctx.profile,
      history: [],
      user: `〔目標〕\n${input.goal.trim()}\n\n〔學生說〕\n${input.say.trim()}`,
      tier: "fast",
      maxTokens: 1500,
    });
  },
  parse(r: AiResult): string {
    return r.text;
  },
};
