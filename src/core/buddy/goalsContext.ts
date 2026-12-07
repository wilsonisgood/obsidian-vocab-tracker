// 18b U2: the 【目前的目標】 block of Buddy's background — what the learner
// has set out to do and how far along they are. Pure text; the wiring gathers
// the inputs.

import type { GoalRecord, GoalStage } from "../goals/model";
import { currentStage, stageDay, stageLength, type StageProgress } from "../goals/stages";
import type { TodayItem } from "../goals/today";

export const MAX_GOALS_IN_CONTEXT = 3;

export interface GoalsContextInput {
  goals: readonly GoalRecord[];
  now: Date;
  progress(g: GoalRecord, stage: GoalStage): StageProgress;
  topicTitle(id: string): string | undefined;
  today: readonly TodayItem[];
}

const TODAY_LABEL: Record<TodayItem["kind"], (n: number) => string> = {
  review: (n) => `複習 ${n} 張`,
  newWords: (n) => `今天的 ${n} 個新字`,
  grammar: (n) => `文法 ${n} 題`,
};

const KIND_LABEL = { vocab: "單字", grammar: "文法主題", poly: "多義字" } as const;

const nameOf = (g: GoalRecord): string => g.title.zh || g.text;

function practiceText(g: GoalRecord, stage: GoalStage, input: GoalsContextInput): string {
  const grammarIds = stage.practices.flatMap((p) => (p.kind === "grammar" ? p.topicIds : []));
  const names = grammarIds.map((id) => input.topicTitle(id) ?? id);
  return input
    .progress(g, stage)
    .items.map((i) => {
      if (i.kind === "work") return `作品：${i.done >= i.total ? "寫了" : "還沒寫"}`;
      const base = `${KIND_LABEL[i.kind]} ${i.done}/${i.total}`;
      return i.kind === "grammar" && names.length ? `${base}（${names.join("、")}）` : base;
    })
    .join("、");
}

function activeLines(g: GoalRecord, input: GoalsContextInput): string[] {
  const stages = g.stages ?? [];
  const stage = currentStage(g);
  if (!stage) return [`- ${nameOf(g)}（進行中：這一輪的階段都做完了）`];
  const n = stages.indexOf(stage) + 1;
  const head = `- ${nameOf(g)}（進行中）：第 ${n} 階段／共 ${stages.length} 階段「${stage.title}」，做完能：${stage.canDo}；第 ${stageDay(stage, input.now)} 天／共 ${stageLength(stage)} 天`;
  const prog = practiceText(g, stage, input);
  return prog ? [head, `  進度：${prog}`] : [head];
}

function todayLine(today: readonly TodayItem[]): string {
  if (!today.length) return "";
  return `今天 3 件事：${today.map((i) => `${TODAY_LABEL[i.kind](i.n)}（${i.done ? "完成" : "還沒"}）`).join("、")}`;
}

export function goalsContextText(input: GoalsContextInput): string {
  const live = input.goals.filter((g) => !g.doneAt && !g.deletedAt);
  if (!live.length) return "【目前的目標】\n還沒有訂目標";
  const staged = (g: GoalRecord) => (g.stages?.length ?? 0) > 0;
  const active = live.filter((g) => staged(g) && !g.pausedAt).slice(0, MAX_GOALS_IN_CONTEXT);
  const lines = active.flatMap((g) => activeLines(g, input));
  for (const g of live) {
    if (active.includes(g)) continue;
    if (g.pausedAt) lines.push(`- ${nameOf(g)}（暫停中）`);
    else if (!staged(g)) lines.push(`- ${nameOf(g)}（還沒排階段）`);
  }
  const today = active.length ? todayLine(input.today) : "";
  return ["【目前的目標】", ...lines, ...(today ? [today] : [])].join("\n");
}
