import { t } from "../../core/i18n";
import { DAY_MS, shouldAskCare, type CareSignals } from "../../core/buddy/care";
import type { CareState, LearnEvent } from "../../core/model/learner";

// 規劃書 18 P3 §5.2 照顧心態 (pure part of careCard.ts): which card, and the
// CareState each answer writes. A small card above the stage bar. It asks (never
// decides): "這週新字先減半？", a holiday the learner picks, and a quiet
// welcome back that never says how far behind they are.

export const WELCOME_GAP_DAYS = 4;
export const WELCOME_REVIEW_COUNT = 10;
export const HOLIDAY_CHOICES: readonly number[] = [1, 3, 7];
export const REDUCE_DAYS = 7;

export type CareCardKind = "reduce" | "holiday" | "welcome";
export interface CareCardView {
  kind: CareCardKind;
  text: string;
}
export interface CareCardDeps {
  yes(): void;
  no(): void;
  // "holiday" only: the learner picked how many days.
  holiday?(days: number): void;
}

// The newest answer's time, or undefined when there is none.
export function lastAnswerAt(events: readonly LearnEvent[]): number | undefined {
  let best: number | undefined;
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!Number.isNaN(t) && (best === undefined || t > best)) best = t;
  }
  return best;
}

// Which card to show now, or null. A holiday in progress shows nothing; a
// long absence shows the welcome (no "behind by" numbers); otherwise the
// reduce question when a signal fires and it is time to ask.
export function careCardView(i: { signals: CareSignals; care: CareState | undefined; events: readonly LearnEvent[]; dueCount: number; now: Date; welcomed?: boolean }): CareCardView | null {
  const now = i.now.getTime();
  if (i.care?.holidayUntil && Date.parse(i.care.holidayUntil) > now) return null;
  const last = lastAnswerAt(i.events);
  if (!i.welcomed && last !== undefined && now - last >= WELCOME_GAP_DAYS * DAY_MS) {
    const n = i.dueCount > 0 ? Math.min(WELCOME_REVIEW_COUNT, i.dueCount) : WELCOME_REVIEW_COUNT;
    return { kind: "welcome", text: t("buddy.care.welcome", { n }) };
  }
  if (shouldAskCare(i.signals, i.care, i.now)) return { kind: "reduce", text: t("buddy.care.reduce") };
  return null;
}

// What setCare receives once the learner says yes / picks a holiday / says no.
export function agreeReduce(care: CareState | undefined, now: Date, factor = 0.5): CareState {
  return { ...care, reduceUntil: new Date(now.getTime() + REDUCE_DAYS * DAY_MS).toISOString(), reduceFactor: factor, lastAskedAt: now.toISOString(), updatedAt: now.toISOString() };
}
export function startHoliday(care: CareState | undefined, now: Date, days: number): CareState {
  return { ...care, holidayUntil: new Date(now.getTime() + days * DAY_MS).toISOString(), updatedAt: now.toISOString() };
}
export function declineCare(care: CareState | undefined, now: Date): CareState {
  return { ...care, lastAskedAt: now.toISOString(), updatedAt: now.toISOString() };
}
