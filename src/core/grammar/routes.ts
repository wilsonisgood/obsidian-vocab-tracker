import type { GrammarTopic } from "../model/grammar";
import { GRAMMAR_TOPICS, topicById } from "./catalog";

// 能力路線 (規劃書 17 §1.1／§3.1, routes from 規劃書 16 §2.2): the 85
// topics grouped into 11 routes × 33 stages by what the learner can say
// once they're through. Every topic has exactly one main route; six also
// appear on another route as a shared node (progress is shared — it's the
// same topic id). `stage` / `difficulty` on the topics stay as they are
// (the weekly report still uses them); this is only another way to group.
// All wording is original (wave 15 rule 2).

export interface RouteStage {
  // "time/3": route id + 1-based stage number. Stored in the map's local
  // memory, so never renumber.
  id: string;
  // "從過去到現在"
  title: string;
  // 學完你能…
  canDo: string;
  examples: string[];
  // 換你試試: a situation to make a sentence about in your head.
  tryIt?: string;
  // Main-route topics, in learning order.
  topicIds: string[];
  // Shared nodes (main route elsewhere).
  shared?: string[];
}

export interface Route {
  id: string;
  // Plain name shown everywhere.
  title: string;
  // 規劃書 16's fantasy name, only for an adventure mode later.
  questName?: string;
  canDo: string;
  stages: RouteStage[];
}

type StageDef = [title: string, canDo: string, examples: string[], topicIds: string[], shared?: string[], tryIt?: string];

function route(id: string, title: string, questName: string, canDo: string, stages: StageDef[]): Route {
  return {
    id,
    title,
    questName,
    canDo,
    stages: stages.map(([t, c, ex, ids, shared, tryIt], i) => ({
      id: `${id}/${i + 1}`,
      title: t,
      canDo: c,
      examples: ex,
      topicIds: ids,
      ...(shared?.length ? { shared } : {}),
      ...(tryIt ? { tryIt } : {}),
    })),
  };
}

export const ROUTES: readonly Route[] = [
  route("intro", "介紹與提問", "新手村", "介紹自己和身邊的人事物，也能開口問問題", [
    ["介紹人和東西", "說出這是什麼、誰是誰、這裡有什麼",
      ["This is my brother, Ken. There's a cat in his room.", "Those books are mine, and I've got two more at home."],
      ["be-verb", "personal-pronouns", "noun-plurals", "demonstratives", "there-is-are", "have-got"], [],
      "介紹一下你房間裡有什麼"],
    ["開口問、請人做", "問別人問題、請別人做事、說出東西是誰的",
      ["Where do you live? Did you see Amy's bag?", "Please close the window. I can do it myself."],
      ["do-does-did-questions", "wh-questions", "imperatives", "possessive-s", "reflexive-pronouns"], [],
      "問新同事三個問題，認識一下他"],
  ]),
  route("time", "說過去、現在、未來", "時光旅人", "把一件事的過去、現在、未來說清楚", [
    ["此刻與日常", "描述每天的習慣和正在發生的事",
      ["I usually take the bus, but today I'm walking.", "I always have coffee at eight in the morning."],
      ["present-simple", "present-continuous", "frequency-adverbs"], ["prepositions-time-place"],
      "說說你平常的早上，和此刻正在做的事"],
    ["昨天、以前與明天", "講昨天發生的事、以前的習慣、接下來的計畫",
      ["I used to live in Tainan. Last year I moved to Taipei.", "Next month I'm going to visit my parents."],
      ["past-simple", "used-to-past-habit", "future-will-going-to"], [],
      "說一件小時候常做、現在不做的事"],
    ["從過去到現在", "談人生經驗，和一直持續到現在的事",
      ["I've been learning English for three years.", "Have you ever tried stinky tofu? I tried it last week."],
      ["present-perfect-intro", "present-perfect-vs-past", "present-perfect-continuous"], [],
      "說說你學某樣東西多久了"],
    ["說一個完整的故事", "把幾件事依先後說成一個故事，也能談未來某個時間點",
      ["By the time I got to the station, the train had left.", "This time next week, I'll be lying on a beach."],
      ["past-perfect", "future-time-clauses", "future-continuous-perfect"], [],
      "說一次差點趕不上車、飛機或約會的經驗"],
    ["時間的細節", "精準表達時間的細微差別，從過去的角度談未來",
      ["I was going to call you, but I forgot.", "She told me she would be late, so I've been reading."],
      ["perfect-vs-progressive-nuance", "future-in-the-past"], ["reported-speech"],
      "說一件你本來打算做、後來沒做的事"],
  ]),
  route("place", "位置、時間與搭配", "空間探險家", "精確描述位置、時間，用對固定搭配", [
    ["在哪裡、什麼時候", "說清楚在哪裡、什麼時候",
      ["The meeting is at three on Monday, in Room 5.", "I was born in May, in a small town."],
      ["prepositions-time-place"], [],
      "約朋友見面：說清楚日期、時間和地點"],
    ["固定搭檔", "用對 depend on、good at、look after 這類搭配",
      ["It depends on the weather.", "I'm good at cooking, so I look after dinner at home."],
      ["verb-preposition", "adjective-preposition", "phrasal-verbs"], [],
      "說一件你很擅長、和一件你很怕的事"],
    ["介系詞的意思", "用介系詞表達原因、方式和抽象的關係",
      ["He was praised for his courage.", "We solved the problem by working together."],
      ["preposition-meaning", "preposition-abstract"], [],
      "說說你是靠什麼方法記單字的"],
  ]),
  route("build", "把句子變長", "句子建築師", "把好幾個想法組成一個自然的長句", [
    ["接起兩個想法", "用 because / but / who / which 把兩句接成一句",
      ["I stayed home because it was raining.", "I have a friend who speaks four languages."],
      ["basic-conjunctions", "relative-clauses-basic"], [],
      "把「我喜歡這家店」和一個理由接成一句"],
    ["加上修飾", "在句子裡補充說明「哪一個」「什麼事」",
      ["My sister, who lives in Paris, doesn't know what I do.", "Feeling tired, I went to bed early."],
      ["relative-clauses-defining-non", "noun-clauses", "participle-clauses-intro"], [],
      "介紹一位朋友，順便補充他住哪裡、做什麼"],
    ["高階句構", "寫出精簡又正式的複雜句",
      ["Having finished the report, she left early.", "The reason for the delay was a lack of staff."],
      ["advanced-relative-clauses", "participle-reduced-clauses", "nominalization", "ellipsis-substitution"], [],
      "用一句話交代你今天完成了什麼、接著做了什麼"],
  ]),
  route("verb", "動詞的形式", "動詞鍊金師", "用對 doing / to do、被動、使役", [
    ["動詞後面接什麼", "知道 enjoy doing、want to do，說出做事的目的",
      ["I enjoy cooking, and I want to learn some new dishes.", "I went out to buy some eggs."],
      ["gerund-infinitive-intro", "purpose-to-infinitive"], [],
      "說一件你很享受做的事，和你最近想學的東西"],
    ["換個角度說", "用被動語態把焦點放在「事情」而不是「誰做的」",
      ["The bridge was built in 1990.", "The new library is being designed by a local team."],
      ["passive-basic", "passive-advanced", "impersonal-passive"], [],
      "介紹你家附近一棟建築：什麼時候蓋的、被拿來做什麼"],
    ["意思會變的動詞", "分清 stop doing / stop to do，說出「請人做」「看見某人在做」",
      ["I stopped to buy coffee on the way.", "She made me wait, and I'm not used to waiting."],
      ["gerund-vs-infinitive-meaning", "used-to-be-used-to", "causative-perception-verbs"], ["participle-adjectives"],
      "說一件你剛搬家或換工作時還不習慣的事"],
  ]),
  route("cond", "條件與假設", "假設魔法師", "表達條件、想像和遺憾", [
    ["如果……就……", "說出條件和結果，也會用 unless、in case",
      ["If it rains tomorrow, we'll stay home.", "Take an umbrella in case it rains."],
      ["conditionals-basic", "conditionals-real", "unless-in-case-as-long-as"], [],
      "說說明天放假的話你會做什麼"],
    ["想像與後悔", "說「要是當初…現在就…」，表達想像和後悔",
      ["If I had more time, I would travel more.", "I wish I had studied harder when I was in school."],
      ["conditionals-unreal", "wish-if-only", "mixed-conditionals"], [],
      "說一件你希望當初做了不一樣選擇的事"],
    ["正式的假設", "用 Had I known… 這種正式寫法",
      ["Had I known about the traffic, I would have left earlier.", "Should you have any questions, please let me know."],
      ["formal-conditional-inversion"], [],
      "用正式的語氣，在 email 結尾請對方有問題再聯絡"],
  ]),
  route("tone", "語氣：能力、推測、建議", "語氣調音師", "調整義務、推測、建議和正式程度", [
    ["能力與義務", "說出會不會、可不可以、一定要",
      ["I can swim, but I have to work tomorrow.", "You mustn't park here."],
      ["can-cant", "must-vs-have-to"], [],
      "說一件你會做的事，和一件這週一定得做的事"],
    ["推測與建議", "委婉地推測和建議（must have been、had better）",
      ["She must have missed the bus.", "You'd better leave now, or you might be late."],
      ["modals-deduction", "would-rather-had-better", "modals-nuance"], [],
      "朋友遲到還沒回訊息，猜猜看發生了什麼"],
    ["語氣與語體", "同一件事寫成輕鬆版和正式版",
      ["It's a nice day, isn't it?", "Reportedly, the plan has changed. We regret any inconvenience."],
      ["question-tags", "stance-adverbs", "register-choice"], [],
      "把「我明天不能去」寫成傳給朋友和寄給主管的兩個版本"],
  ]),
  route("paint", "形容與比較", "描繪師", "生動地形容、清楚地比較", [
    ["形容得更生動", "分清 bored / boring，用副詞修飾動作",
      ["I was bored because the movie was boring.", "She sings beautifully, and she always practises hard."],
      ["adjectives-adverbs", "participle-adjectives"], ["frequency-adverbs"],
      "形容一部讓你很失望的電影"],
    ["比一比", "比較兩樣東西，說出「越來越…」「最…之一」",
      ["This phone is much cheaper than that one.", "It's getting colder and colder. It's one of the coldest winters ever."],
      ["comparatives-superlatives", "comparison-advanced"], [],
      "比較你住過的兩個地方"],
  ]),
  route("qty", "哪一個、有多少", "數量獵人", "說準「哪一個、多少、全部還是一部分」", [
    ["a / the / some", "用對冠詞和量詞",
      ["I need some water and an apple.", "There isn't much milk left, but we have a lot of eggs."],
      ["articles-basic", "countable-uncountable", "some-any-much-many"], [],
      "說說冰箱裡還剩什麼、缺什麼"],
    ["全部、每個、沒有", "說出「兩個都」「每一個」「幾乎沒有」",
      ["Both of my parents work.", "Each student has a locker, but few of them use it."],
      ["all-both-each", "negation-quantifiers-advanced"], [],
      "說說你的朋友們：大家都喜歡什麼、幾乎沒人做什麼"],
    ["精準指涉", "搞定 the number of / a number of、each of… is 這類難點",
      ["The number of students is growing.", "A number of people have asked about the course."],
      ["articles-advanced", "determiners-reference", "agreement-difficult"], [],
      "描述一個最近變多或變少的現象"],
  ]),
  route("link", "轉折、轉述與連貫", "銜接大師", "轉述別人的話，寫出前後連貫的段落", [
    ["轉折與讓步", "用 although、however、despite 表達轉折",
      ["Although it was late, she kept working.", "The hotel was old. However, the staff were lovely."],
      ["concession-contrast"], ["basic-conjunctions"],
      "說一件「雖然很累，還是做了」的事"],
    ["轉述", "轉述別人說過的話",
      ["He said he would come.", "My boss asked me whether I could stay late."],
      ["reported-speech"], [],
      "轉述一句今天有人對你說的話"],
    ["整篇串起來", "寫出段落之間有邏輯的文章",
      ["Prices rose sharply, whereas wages stayed flat.", "In addition, the new plan is cheaper. As a result, most people prefer it."],
      ["discourse-connectors"], ["ellipsis-substitution"],
      "用三句話說明你為什麼想換工作或搬家"],
  ]),
  route("focus", "強調與焦點", "表達藝術家", "決定句子的焦點，強調最想說的事", [
    ["強調", "用 It was… that、What I need is… 強調重點",
      ["What I need is more time.", "It was my sister who found the keys."],
      ["emphasis-do-so-such", "cleft-sentences", "formal-it-object"], [],
      "強調一件你現在最需要的東西"],
    ["倒裝", "用 Never have I… 這種倒裝製造效果",
      ["Never have I seen such a mess.", "Tired as I was, I finished the report."],
      ["negative-inversion", "concessive-inversion"], [],
      "用倒裝說一個你從來沒見過的景象"],
    ["資訊的順序", "安排舊資訊和新資訊的順序，讓文章讀起來順",
      ["Most surprising was the price.", "Not until the end did I understand the story."],
      ["word-order-information-structure", "advanced-negation"], [],
      "介紹一家店，把最讓你驚訝的地方放在句子開頭"],
  ]),
];

const ROUTE_BY_ID = new Map(ROUTES.map((r) => [r.id, r]));
const MAIN = new Map<string, { route: Route; stage: RouteStage; index: number }>();
for (const r of ROUTES) r.stages.forEach((s, index) => s.topicIds.forEach((id) => MAIN.set(id, { route: r, stage: s, index })));

const STAGE_BY_ID = new Map<string, { route: Route; stage: RouteStage; index: number }>();
for (const r of ROUTES) r.stages.forEach((stage, index) => STAGE_BY_ID.set(stage.id, { route: r, stage, index }));

// "time/3" → its route, stage and 0-based index.
export function stageById(id: string): { route: Route; stage: RouteStage; index: number } | undefined {
  return STAGE_BY_ID.get(id);
}

export function routeById(id: string): Route | undefined {
  return ROUTE_BY_ID.get(id);
}

// The topic's main route and stage (`index` 0-based). Undefined only for an
// id outside the catalog.
export function routeOf(topicId: string): { route: Route; stage: RouteStage; index: number } | undefined {
  return MAIN.get(topicId);
}

// Main nodes then shared ones, as topics (unknown ids dropped).
export function stageTopics(stage: RouteStage): GrammarTopic[] {
  return [...stage.topicIds, ...(stage.shared ?? [])].map((id) => topicById(id)).filter((t): t is GrammarTopic => !!t);
}

// Every topic shown on the route (main + shared), without duplicates.
export function routeTopicIds(r: Route): string[] {
  return [...new Set(r.stages.flatMap((s) => [...s.topicIds, ...(s.shared ?? [])]))];
}

// 「說過去、現在、未來 › 從過去到現在」
export function routePath(topicId: string): string {
  const w = routeOf(topicId);
  return w ? `${w.route.title} › ${w.stage.title}` : "";
}

// ①…⑩ for a 0-based stage index.
export function stageMark(index: number): string {
  return String.fromCharCode(0x2460 + index);
}

// 難度點: difficulty 1–3 ●○○, 4–6 ●●○, 7–9 ●●●.
export function difficultyDots(difficulty: number): string {
  return difficulty >= 7 ? "●●●" : difficulty >= 4 ? "●●○" : "●○○";
}

// For tests: each catalog topic's main route count.
export function mainRouteCounts(): Map<string, number> {
  const m = new Map<string, number>(GRAMMAR_TOPICS.map((t) => [t.id, 0]));
  for (const r of ROUTES) for (const s of r.stages) for (const id of s.topicIds) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}
