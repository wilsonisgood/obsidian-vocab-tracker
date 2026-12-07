import type { LearnEvent } from "../model/learner";
import type { GoalRecord } from "./model";
import { activeStagedGoals, currentStage, goalTopicIds } from "./stages";
import type { WordStageState } from "./stages";
import { localDayOf } from "../learner/reading";

// 規劃書 18 P2: 今天 3 件事 — due reviews, today's new words, three
// questions on the current stage's grammar. Computed, never stored. Pure.

export const TODAY_GRAMMAR_TARGET = 3;
export const MINUTES_GAP = 5;
const MIN_DAYS = 3;

export interface TodayProviders {
  dueCards(): number;
  addedToday(goalId: string): string[];
  wordState(w: string): WordStageState;
  grammarAnsweredToday(topicIds: readonly string[]): number;
}

export interface TodayItem {
  kind: "review" | "newWords" | "grammar";
  label: string;
  done: boolean;
  // A NavTarget id.
  go: string;
}

const L = {
  review: (n: number) => (n > 0 ? `複習 ${n} 張` : "今天的複習清完了"),
  newWords: (n: number) => `今天的 ${n} 個新字`,
  grammar: `文法 ${TODAY_GRAMMAR_TARGET} 題`,
};

export function todayThings(goals: readonly GoalRecord[], p: TodayProviders): TodayItem[] {
  const due = p.dueCards();
  // Nothing due when asked: the reviews are cleared (or there were none).
  const items: TodayItem[] = [{ kind: "review", label: L.review(due), done: due <= 0, go: "page:flashcards" }];
  const active = activeStagedGoals(goals);
  if (!active.length) return items;

  const words: string[] = [];
  for (const g of active) for (const w of p.addedToday(g.id)) if (!words.includes(w)) words.push(w);
  if (words.length) {
    items.push({ kind: "newWords", label: L.newWords(words.length), done: words.every((w) => p.wordState(w) === "studied"), go: "page:flashcards" });
  }

  for (const g of active) {
    const ids = goalTopicIds(g);
    if (!ids.length || !currentStage(g)) continue;
    items.push({ kind: "grammar", label: L.grammar, done: p.grammarAnsweredToday(ids) >= TODAY_GRAMMAR_TARGET, go: `goal:${g.id}` });
    break;
  }
  return items.slice(0, 3);
}

// Average minutes per day over the days (last `days`) that have answers;
// null with fewer than 3 such days.
export function actualDailyMinutes(events: readonly LearnEvent[], now: Date, days = 14): number | null {
  const since = now.getTime() - days * 86_400_000;
  const perDay = new Map<string, number>();
  for (const e of events) {
    const t = Date.parse(e.at);
    if (Number.isNaN(t) || t < since || t > now.getTime()) continue;
    const day = localDayOf(new Date(t));
    perDay.set(day, (perDay.get(day) ?? 0) + (e.ms ?? 0));
  }
  if (perDay.size < MIN_DAYS) return null;
  let total = 0;
  for (const v of perDay.values()) total += v;
  return total / perDay.size / 60_000;
}

// Differ by 5 minutes or more from the setting → a nudge.
export function minutesReminder(setting: number, actual: number | null): "more" | "less" | null {
  if (actual === null) return null;
  if (actual - setting >= MINUTES_GAP) return "more";
  if (setting - actual >= MINUTES_GAP) return "less";
  return null;
}
