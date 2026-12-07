import { cardsByDay, type CardView } from "../../core/buddy/cards";
import type { GoalRecord } from "../../core/goals/model";
import { topicLogKey, type TopicLogEntry } from "../../core/learner/topicLog";

// 筆記本 (規劃書 18 §6.2 ③): the pure side of the 整理 tab — what each view
// shows, built from the computed cards, the goals and the topic log.

export type NotebookView = "topic" | "goal" | "day";

export function cardIcon(key: string): string {
  if (key.startsWith("grammar-objective:") || key.startsWith("grammar:")) return "🧭";
  if (key.startsWith("sense:")) return "🌳";
  if (key.startsWith("word:")) return "🃏";
  return "💭";
}

export function goalName(g: GoalRecord): string {
  return g.title.zh || g.title.en || g.text;
}

export function shortDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function visibleCards(views: readonly CardView[], showHidden: boolean): CardView[] {
  return views.filter((v) => showHidden || !v.hidden);
}

export interface WherePill {
  text: string;
  shared?: boolean;
}

// 出現在: 「目標 · 階段」 pills; a card in two or more goals also gets 「共通」.
export function wherePills(view: CardView, goals: readonly GoalRecord[], sharedLabel: string): WherePill[] {
  const pills: WherePill[] = [];
  const goalIds = new Set<string>();
  for (const w of view.where) {
    const g = goals.find((x) => x.id === w.goalId);
    const s = g?.stages?.find((x) => x.id === w.stageId);
    if (!g || !s) continue;
    goalIds.add(g.id);
    pills.push({ text: `${goalName(g)} · ${s.title}` });
  }
  if (goalIds.size >= 2) pills.push({ text: sharedLabel, shared: true });
  return pills;
}

export interface HarvestRow {
  day: string;
  topics: string;
  entry: { threadId: string; start: number; notePath?: string };
}

// 收穫 list of one card: newest first.
export function harvestRows(view: CardView, log: readonly TopicLogEntry[]): HarvestRow[] {
  const byKey = new Map(log.map((e) => [topicLogKey(e), e]));
  return [...view.entries]
    .reverse()
    .map((e) => ({
      day: shortDay(e.at),
      topics: byKey.get(topicLogKey(e))?.topics.join("、") ?? "",
      entry: { threadId: e.threadId, start: e.start, ...(e.notePath ? { notePath: e.notePath } : {}) },
    }));
}

export interface GoalGroup {
  goalId: string;
  title: string;
  stages: { stageId: string; title: string; current: boolean; cards: CardView[] }[];
}

// 依目標: goal → stages (newest first) → the cards touched in that stage.
// Stages without any visible card are left out; so are deleted goals.
export function groupByGoal(views: readonly CardView[], goals: readonly GoalRecord[]): GoalGroup[] {
  const out: GoalGroup[] = [];
  for (const g of goals) {
    if (g.deletedAt) continue;
    const stages: GoalGroup["stages"] = [];
    for (const s of g.stages ?? []) {
      const cards = views.filter((v) => v.where.some((w) => w.goalId === g.id && w.stageId === s.id));
      if (cards.length) stages.push({ stageId: s.id, title: s.title, current: !!s.startedAt && !s.doneAt, cards });
    }
    if (stages.length) out.push({ goalId: g.id, title: goalName(g), stages: stages.reverse() });
  }
  return out;
}

export interface DayRow {
  day: string;
  label: string;
  entries: { entry: TopicLogEntry; text: string }[];
}

// 依日期: the daily-note view, newest day first. `names` turns a ref key into
// a card name; the entry's free topics are added as typed.
export function dayRows(log: readonly TopicLogEntry[], names: (key: string) => string, today: string, todayLabel: string): DayRow[] {
  return cardsByDay(log).map(({ day, entries }) => {
    const [, m, d] = day.split("-");
    const base = `${Number(m)}/${Number(d)}`;
    return {
      day,
      label: day === today ? `${base}（${todayLabel}）` : base,
      entries: entries.map((entry) => {
        const parts = [...entry.refs.map((r) => names(`${r.kind}:${r.id}`)), ...entry.topics];
        return { entry, text: [...new Set(parts.filter(Boolean))].join("、") };
      }),
    };
  });
}
