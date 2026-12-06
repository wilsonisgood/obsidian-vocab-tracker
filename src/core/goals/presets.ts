import type { GoalRecord, GoalSentence, GoalSkill, GrammarLevel } from "./model";

// 預設目標 (規劃書 17 §2.2): nine goals that need no AI. The sample, the
// topics with what each does in this goal, and the phrases are written by
// hand here; which topics count as 已具備 is worked out live from the
// learning record. All wording is original (rule 5).

type TopicDef = [topicId: string, why: string, level: GrammarLevel, before?: string, after?: string];
// One sentence = pieces; a piece with a topic id is highlighted.
type Piece = [text: string, topicId?: string];
type PhraseDef = [en: string, zh: string, example: string];

export interface PresetDef {
  id: string;
  zh: string;
  en: string;
  topics: TopicDef[];
  sample: Piece[][];
  phrases: PhraseDef[];
  buddy: string;
}

export const PRESETS: readonly PresetDef[] = [
  {
    id: "intro",
    zh: "自我介紹",
    en: "Introduce myself.",
    topics: [
      ["be-verb", "說自己是誰、做什麼", "base"],
      ["present-simple", "說平常的生活和工作", "base"],
      ["frequency-adverbs", "說多常做一件事", "base"],
      ["can-cant", "說自己會什麼", "base"],
      ["basic-conjunctions", "把幾件事接成一句", "rich", "I live in Taichung. I work from home.", "I live in Taichung, and I sometimes work from home."],
    ],
    sample: [
      [["Hi, "], ["I'm", "be-verb"], [" Lin. I "], ["am", "be-verb"], [" a product designer, "], ["and", "basic-conjunctions"], [" I "], ["live", "present-simple"], [" in Taichung with my two cats. "]],
      [["I "], ["usually", "frequency-adverbs"], [" "], ["start", "present-simple"], [" work at nine, "], ["but", "basic-conjunctions"], [" I "], ["sometimes", "frequency-adverbs"], [" work from home on Fridays. "]],
      [["I "], ["can speak", "can-cant"], [" English and a little Japanese, "], ["so", "basic-conjunctions"], [" I "], ["often", "frequency-adverbs"], [" help our team with overseas clients. "]],
      [["In my free time, I "], ["go", "present-simple"], [" hiking "], ["because", "basic-conjunctions"], [" it helps me clear my head."]],
    ],
    phrases: [
      ["product designer", "產品設計師", "I am a product designer, and I live in Taichung with my two cats."],
      ["work from home", "在家工作", "I sometimes work from home on Fridays."],
      ["overseas client", "海外客戶", "I often help our team with overseas clients."],
      ["in my free time", "空閒時", "In my free time, I go hiking because it helps me clear my head."],
      ["clear my head", "讓腦袋放空", "In my free time, I go hiking because it helps me clear my head."],
    ],
    buddy: "自我介紹用到的大多是最常用的句型，骨架很容易搭起來。這次多留意連接詞：把短句用 and、but、so、because 接起來，介紹聽起來就不會像在填表格。寫完可以試著多加一句「為什麼」，例如你為什麼喜歡現在的工作。",
  },
  {
    id: "work",
    zh: "寫過去的工作經歷",
    en: "Write about my past work experience.",
    topics: [
      ["past-simple", "交代以前在哪裡、做了什麼", "base"],
      ["prepositions-time-place", "寫出任職的時間和地點", "base"],
      ["present-perfect-vs-past", "說到現在累積的經驗和成果", "precise", "I led several projects.", "Since then, I have led several projects."],
      ["relative-clauses-basic", "補充說明專案在做什麼", "rich", "I led projects. They helped clients grow.", "I led projects that helped clients grow."],
      ["basic-conjunctions", "把原因、轉折串起來", "rich", "The work was hard. I learned a lot.", "The work was hard, but I learned a lot."],
    ],
    sample: [
      [["I "], ["worked", "past-simple"], [" at a small design studio "], ["in Taipei", "prepositions-time-place"], [" "], ["from 2019 to 2023", "prepositions-time-place"], [". "]],
      [["I "], ["was", "past-simple"], [" responsible for the company website and two mobile apps. "]],
      [["I "], ["worked", "past-simple"], [" closely with our engineers, "], ["and", "basic-conjunctions"], [" our redesign resulted in 30% more sign-ups. "]],
      [["Since then, I "], ["have led", "present-perfect-vs-past"], [" several projects "], ["that helped", "relative-clauses-basic"], [" clients grow their sales. "]],
      [["The work was hard, "], ["but", "basic-conjunctions"], [" I "], ["learned", "past-simple"], [" a lot "], ["because", "basic-conjunctions"], [" my team always shared ideas."]],
    ],
    phrases: [
      ["be responsible for", "負責…", "I was responsible for the company website and two mobile apps."],
      ["work closely with", "和…密切合作", "I worked closely with our engineers, and our redesign resulted in 30% more sign-ups."],
      ["result in", "帶來、造成", "Our redesign resulted in 30% more sign-ups."],
      ["lead a project", "主導專案", "Since then, I have led several projects that helped clients grow their sales."],
      ["share ideas", "分享想法", "I learned a lot because my team always shared ideas."],
    ],
    buddy: "工作經歷的骨架是過去式和時間、地點介系詞，先把「在哪裡、什麼時候、做了什麼」交代清楚。想讓它更有份量，就用現在完成式把「一路做到現在的成果」說出來，再用關係子句補一句專案在做什麼，讀起來會從流水帳變成有重點的經歷。",
  },
  {
    id: "trip",
    zh: "寫一次旅行",
    en: "Write about a trip.",
    topics: [
      ["past-simple", "說旅途中發生的事", "base"],
      ["adjectives-adverbs", "形容看到的東西", "base"],
      ["comparatives-superlatives", "和預期、和別的地方比較", "base"],
      ["prepositions-time-place", "交代時間和地點", "base"],
      ["past-perfect", "說「在那之前從沒…」", "precise", "We never saw so many temples.", "We had never seen so many temples before."],
    ],
    sample: [
      [["Last spring, I "], ["went", "past-simple"], [" to Kyoto with my sister. We "], ["had never seen", "past-perfect"], [" so many temples before. "]],
      [["The streets were "], ["quiet", "adjectives-adverbs"], [" and the food was "], ["amazing", "adjectives-adverbs"], [". "]],
      [["The trains were "], ["much cleaner than", "comparatives-superlatives"], [" I expected, and it was "], ["the most relaxing", "comparatives-superlatives"], [" trip of the year. "]],
      [["We "], ["arrived", "past-simple"], [" "], ["at the hotel", "prepositions-time-place"], [" "], ["on Friday night", "prepositions-time-place"], [" and "], ["walked", "past-simple"], [" "], ["slowly", "adjectives-adverbs"], [" along the river. "]],
      [["By the time we left, I "], ["had already planned", "past-perfect"], [" my next visit."]],
    ],
    phrases: [
      ["go sightseeing", "觀光", "We went sightseeing all day and walked slowly along the river."],
      ["be impressed by", "對…印象深刻", "I was impressed by how quiet the streets were."],
      ["local food", "在地美食", "The local food was amazing."],
      ["than I expected", "比我預期的…", "The trains were much cleaner than I expected."],
      ["plan my next visit", "計畫下次再去", "By the time we left, I had already planned my next visit."],
    ],
    buddy: "旅行文的骨架是過去式、形容詞和比較級：去了哪裡、看到什麼、跟想像的差多少。這次試試過去完成式，「在那之前從沒看過」這種感覺，正是旅行文最動人的地方。先練幾題，再回來把你最難忘的一刻寫成一句。",
  },
  {
    id: "leave",
    zh: "寫請假／道歉的 email",
    en: "Write an email to ask for a day off or say sorry.",
    topics: [
      ["can-cant", "說明沒辦法到", "base"],
      ["future-will-going-to", "交代之後的安排", "base"],
      ["basic-conjunctions", "說原因和結果", "rich", "I have an appointment. I can't come.", "I have an appointment, so I can't come."],
      ["modals-nuance", "客氣地提出請求", "precise", "Tell me if it's OK.", "Could you let me know if this is all right?"],
      ["register-choice", "用 email 的正式語氣", "precise", "I want a day off.", "I am writing to ask for a day off."],
    ],
    sample: [
      [["Dear Ms. Chen, "], ["I am writing to ask", "register-choice"], [" for a day off on Friday. "]],
      [["I have a doctor's appointment in the morning, "], ["so", "basic-conjunctions"], [" I "], ["can't come", "can-cant"], [" to the office. "]],
      [["I "], ["will finish", "future-will-going-to"], [" the report on Thursday, "], ["and", "basic-conjunctions"], [" Ben "], ["is going to cover", "future-will-going-to"], [" my meetings. "]],
      [["I am sorry for the short notice. "], ["Could you", "modals-nuance"], [" let me know if this is all right? "]],
      [["Thank you for your understanding.", "register-choice"]],
    ],
    phrases: [
      ["ask for a day off", "請一天假", "I am writing to ask for a day off on Friday."],
      ["doctor's appointment", "看醫生的預約", "I have a doctor's appointment in the morning, so I can't come to the office."],
      ["cover my meetings", "代我開會", "Ben is going to cover my meetings."],
      ["short notice", "臨時通知", "I am sorry for the short notice."],
      ["Thank you for your understanding.", "感謝體諒", "Thank you for your understanding."],
    ],
    buddy: "請假信最怕的不是文法錯，而是語氣太直接。can't 和 will 交代事情就夠了，這次把力氣放在「客氣」上：用 Could you 提出請求、用 I am writing to 開頭，再用 so 把原因和結果接起來，主管讀起來會舒服很多。",
  },
  {
    id: "advice",
    zh: "給別人建議",
    en: "Give someone advice.",
    topics: [
      ["imperatives", "直接說「試試這樣做」", "base"],
      ["must-vs-have-to", "分清「一定要」和「不得不」", "precise", "You must to sleep more.", "You have to get enough sleep before the exam."],
      ["would-rather-had-better", "說「最好…」的提醒", "precise", "You should not stay up late, it is bad.", "You'd better not stay up late."],
      ["conditionals-real", "說「如果…就會…」", "rich", "Study every day. You will pass.", "If you study a little every day, you'll pass."],
      ["modals-nuance", "讓建議聽起來不強迫", "precise", "Do it this way.", "You might want to try it this way."],
    ],
    sample: [
      [["You've got a big exam next month, so here are a few ideas. "]],
      [["First, "], ["make", "imperatives"], [" a simple plan and "], ["keep", "imperatives"], [" it on your desk. "]],
      [["If you study a little every day, you'll", "conditionals-real"], [" remember much more than if you cram. "]],
      [["You "], ["don't have to", "must-vs-have-to"], [" study all night, but you "], ["have to", "must-vs-have-to"], [" get enough sleep. "]],
      [["You'd better not", "would-rather-had-better"], [" leave everything to the last week. "]],
      [["You "], ["might want to", "modals-nuance"], [" find a study partner, too. "], ["Don't", "imperatives"], [" forget to take breaks!"]],
    ],
    phrases: [
      ["make a plan", "訂計畫", "First, make a simple plan and keep it on your desk."],
      ["cram", "臨時抱佛腳", "You'll remember much more than if you cram."],
      ["get enough sleep", "睡飽", "You don't have to study all night, but you have to get enough sleep."],
      ["leave something to the last minute", "拖到最後一刻", "You'd better not leave everything to the last week."],
      ["study partner", "讀書夥伴", "You might want to find a study partner, too."],
      ["take a break", "休息一下", "Don't forget to take breaks!"],
    ],
    buddy: "給建議時，命令句最直接，但全篇都用命令句會像在下指令。這次的重點是語氣的層次：have to 和 don't have to 分清「一定要」和「不用」，had better 用來提醒，might want to 讓建議聽起來是在幫忙，不是在要求。",
  },
  {
    id: "plan",
    zh: "說明計畫與目標",
    en: "Explain my plans and goals.",
    topics: [
      ["future-will-going-to", "說接下來要做什麼", "base"],
      ["purpose-to-infinitive", "說做這件事是為了什麼", "rich", "I take a class. I want to improve my English.", "I'm taking a class to improve my English."],
      ["future-time-clauses", "說「等…之後就…」", "precise", "When I will finish, I will apply.", "When I finish the course, I'll apply for the job."],
      ["future-continuous-perfect", "說未來某個時間點的狀態", "precise", "Next year I work in Tokyo.", "This time next year, I'll be working in Tokyo."],
      ["conditionals-real", "說可能的情況和打算", "rich", "Maybe I don't get the job. I try again.", "If I don't get the job, I'll try again."],
    ],
    sample: [
      [["This year, I'm "], ["going to", "future-will-going-to"], [" focus on my career. "]],
      [["I'm taking an online course "], ["to improve", "purpose-to-infinitive"], [" my English, and I practise every evening "], ["to keep", "purpose-to-infinitive"], [" the habit. "]],
      [["When I finish", "future-time-clauses"], [" the course in June, I "], ["will apply", "future-will-going-to"], [" for a job at an international company. "]],
      [["If I don't get", "conditionals-real"], [" an offer, I'll keep improving and try again. "]],
      [["By the end of next year, I "], ["will have saved", "future-continuous-perfect"], [" enough money, and I hope I "], ["will be working", "future-continuous-perfect"], [" in Tokyo."]],
    ],
    phrases: [
      ["focus on", "專注在…", "This year, I'm going to focus on my career."],
      ["online course", "線上課程", "I'm taking an online course to improve my English."],
      ["keep the habit", "維持習慣", "I practise every evening to keep the habit."],
      ["apply for a job", "應徵工作", "When I finish the course in June, I will apply for a job at an international company."],
      ["save money", "存錢", "By the end of next year, I will have saved enough money."],
    ],
    buddy: "說計畫時，will 和 be going to 是骨架。想讓計畫聽起來有條理，就用 to 說出目的，用 When I finish 說出先後；最後試試 will be working、will have saved，把「一年後的我」描述出來，整段會很有畫面。",
  },
  {
    id: "chart",
    zh: "描述圖表與數據變化",
    en: "Describe a chart and how the numbers changed.",
    topics: [
      ["comparatives-superlatives", "比較高低、找出最多最少", "base"],
      ["present-perfect-intro", "說到目前為止的變化", "precise", "The price rose since 2020.", "The price has risen since 2020."],
      ["comparison-advanced", "說「越來越…」「是…的兩倍」", "rich", "Sales went up. Sales went up again.", "Sales grew faster and faster, reaching twice the 2020 level."],
      ["passive-basic", "把焦點放在數據本身", "precise", "People sold 500 units.", "500 units were sold."],
      ["concession-contrast", "說「雖然…但…」的對比", "rich", "Online sales rose. Store sales fell.", "While online sales rose, store sales fell."],
    ],
    sample: [
      [["The chart shows how many bikes "], ["were sold", "passive-basic"], [" in our city from 2020 to 2024. "]],
      [["Sales "], ["have grown", "present-perfect-intro"], [" every year, and they grew "], ["faster and faster", "comparison-advanced"], [" after 2022. "]],
      [["In 2024, about 12,000 bikes "], ["were sold", "passive-basic"], [", which is "], ["twice as many as", "comparison-advanced"], [" in 2020. "]],
      [["Electric bikes became "], ["the most popular", "comparatives-superlatives"], [" type, and they are now "], ["more expensive than", "comparatives-superlatives"], [" regular bikes. "]],
      [["While", "concession-contrast"], [" online sales rose sharply, sales in small shops "], ["have stayed", "present-perfect-intro"], [" almost the same."]],
    ],
    phrases: [
      ["the chart shows", "圖表顯示", "The chart shows how many bikes were sold in our city from 2020 to 2024."],
      ["rise sharply", "急遽上升", "While online sales rose sharply, sales in small shops have stayed almost the same."],
      ["twice as many as", "是…的兩倍", "In 2024, about 12,000 bikes were sold, which is twice as many as in 2020."],
      ["stay almost the same", "幾乎沒變", "Sales in small shops have stayed almost the same."],
      ["compared with", "和…相比", "Compared with regular bikes, electric bikes are more expensive."],
    ],
    buddy: "描述圖表的骨架是比較級：誰高、誰低、哪個最多。要寫得像報告，就靠三個寫法：現在完成式說「到目前為止的變化」、被動語態把焦點放在數字上、while 把兩個相反的趨勢放在同一句。先抓一張你熟悉的圖來試寫看看。",
  },
  {
    id: "opinion",
    zh: "表達意見、正反論證",
    en: "Give my opinion with reasons for and against.",
    topics: [
      ["noun-clauses", "說「我認為…」「重點是…」", "rich", "I think. Homework is useful.", "I believe that homework is useful when it is short."],
      ["concession-contrast", "先讓步、再說自己的看法", "rich", "Some people disagree. I think it helps.", "Although some people disagree, I think it helps."],
      ["conditionals-unreal", "想像另一種情況", "rich", "There is no homework. Students forget.", "If there were no homework, many students would forget what they learned."],
      ["stance-adverbs", "表明自己的立場和把握", "precise", "It is true that it helps.", "Clearly, it helps."],
      ["discourse-connectors", "讓段落之間有邏輯", "precise", "Also it is good. And it is cheap.", "Moreover, it is cheap. As a result, more schools use it."],
    ],
    sample: [
      [["Many people ask "], ["whether homework is really useful", "noun-clauses"], [". "]],
      [["Although", "concession-contrast"], [" too much homework can make students tired, I believe "], ["that short daily practice helps", "noun-clauses"], [". "]],
      [["If there were no homework, many students would forget", "conditionals-unreal"], [" what they learned in class. "]],
      [["Clearly", "stance-adverbs"], [", the problem is not homework itself but the amount. "]],
      [["Moreover", "discourse-connectors"], [", teachers can use it to see who needs help. "]],
      [["As a result", "discourse-connectors"], [", I think schools should give less homework, not none."]],
    ],
    phrases: [
      ["I believe that", "我相信…", "I believe that short daily practice helps."],
      ["the problem is not … but …", "問題不在…而在…", "The problem is not homework itself but the amount."],
      ["make someone tired", "讓人疲累", "Although too much homework can make students tired, I believe that short daily practice helps."],
      ["need help", "需要幫助", "Teachers can use it to see who needs help."],
      ["less, not none", "少一點，而不是完全沒有", "Schools should give less homework, not none."],
    ],
    buddy: "寫意見文，最重要的是讓人看出你想過另一邊。這個目標的寫法都在幫你做這件事：although 先讓步、名詞子句說出你的看法、If there were… 想像另一種情況，最後用 Moreover、As a result 把理由串起來。先挑一個你真的有意見的題目。",
  },
  {
    id: "story",
    zh: "寫一段小故事",
    en: "Write a short story.",
    topics: [
      ["past-simple", "依序說發生了什麼", "base"],
      ["past-perfect", "交代「在那之前已經…」", "precise", "When I arrived, the bus left.", "When I arrived, the bus had already left."],
      ["reported-speech", "轉述角色說的話", "rich", "She said: \"I am lost.\"", "She said that she was lost."],
      ["relative-clauses-basic", "補充介紹人物和東西", "rich", "I met a girl. She had a red umbrella.", "I met a girl who had a red umbrella."],
      ["participle-clauses-intro", "讓動作接得更緊湊", "rich", "I opened the door. I saw a cat.", "Opening the door, I saw a cat."],
    ],
    sample: [
      [["Last winter, I "], ["missed", "past-simple"], [" the last train home. "]],
      [["When I "], ["got", "past-simple"], [" to the station, the gates "], ["had already closed", "past-perfect"], [". "]],
      [["I "], ["met", "past-simple"], [" an old man "], ["who was selling", "relative-clauses-basic"], [" hot tea outside. "]],
      [["He told me that he had worked", "reported-speech"], [" there for thirty years. "]],
      [["Holding", "participle-clauses-intro"], [" a warm cup, I listened to his stories until morning. "]],
      [["I "], ["had never enjoyed", "past-perfect"], [" a cold night so much."]],
    ],
    phrases: [
      ["miss the last train", "錯過末班車", "Last winter, I missed the last train home."],
      ["sell something outside", "在外面賣…", "I met an old man who was selling hot tea outside."],
      ["for thirty years", "三十年來", "He told me that he had worked there for thirty years."],
      ["until morning", "直到早上", "Holding a warm cup, I listened to his stories until morning."],
      ["a cold night", "寒冷的夜晚", "I had never enjoyed a cold night so much."],
    ],
    buddy: "故事的骨架是過去式，照順序說就能講完。想讓故事有起伏，就用過去完成式交代「在那之前已經發生的事」，用關係子句介紹人物，再用轉述把角色的話帶進來。分詞構句可以留到最後，讓動作接得更緊湊。",
  },
];

export function presetById(id: string): PresetDef | undefined {
  return PRESETS.find((p) => p.id === id);
}

export function presetGoalId(presetId: string): string {
  return `preset:${presetId}`;
}

// The goal record of a preset (not yet saved).
export function presetGoal(def: PresetDef, now: Date): GoalRecord {
  const skills: GoalSkill[] = def.topics.map(([topicId, why, level, before, after]) => ({
    kind: "grammar" as const,
    topicId,
    why,
    level,
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
  }));
  const topicSkill = new Map(def.topics.map(([id], i) => [id, i]));
  for (const [text, zh, example] of def.phrases) skills.push({ kind: "vocab", text, zh, example });
  const sample: GoalSentence[] = def.sample.map((pieces) => {
    const marks = pieces
      .filter(([, id]) => id !== undefined && topicSkill.has(id))
      .map(([text, id]) => ({ text, skill: topicSkill.get(id!)! }));
    return { en: pieces.map(([text]) => text).join("").trim(), marks };
  });
  const at = now.toISOString();
  return {
    id: presetGoalId(def.id),
    source: "preset",
    text: def.zh,
    title: { en: def.en, zh: def.zh },
    sample,
    skills,
    buddy: def.buddy,
    createdAt: at,
    updatedAt: at,
  };
}
