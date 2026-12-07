// 照顧心態 (規劃書 18 §5.2): signals that the load may be too heavy, when to
// ask about it, and the daily new-word count once the learner agreed. Pure.
import { PACE_WINDOW, answerPace } from "../learner/answerPace";
import type { CareState, LearnEvent } from "../model/learner";

export const DAY_MS = 86_400_000;
export const ACCURACY_DROP = 0.15;
export const SLOWER_FACTOR = 1.4;
export const DUE_HEAVY = 80;
export const ASK_GAP_DAYS = 7;
export const MIN_WINDOW_ANSWERS = 8;

export interface CareSignals {
  accuracyDrop: boolean;
  slower: boolean;
  dueHeavy: boolean;
}

function rate(events: readonly LearnEvent[], from: number, to: number): { rate: number; n: number } | null {
  let right = 0;
  let n = 0;
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!(t >= from && t < to)) continue;
    if (e.result === "correct") {
      right++;
      n++;
    } else if (e.result === "wrong" || e.result === "hinted") n++;
  }
  return n >= MIN_WINDOW_ANSWERS ? { rate: right / n, n } : null;
}

export function careSignals(events: readonly LearnEvent[], dueCount: number, now: Date): CareSignals {
  const t = now.getTime();
  const recent = rate(events, t - 7 * DAY_MS, t + 1);
  const before = rate(events, t - 21 * DAY_MS, t - 7 * DAY_MS);
  const accuracyDrop = !!recent && !!before && before.rate - recent.rate >= ACCURACY_DROP - 1e-9;
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const slower = answerPace(sorted).some((p) => p.prevAvgMs !== undefined && p.n >= PACE_WINDOW && p.avgMs >= p.prevAvgMs * SLOWER_FACTOR);
  return { accuracyDrop, slower, dueHeavy: dueCount >= DUE_HEAVY };
}

function active(until: string | undefined, now: Date): boolean {
  return !!until && Date.parse(until) > now.getTime();
}

export function shouldAskCare(signals: CareSignals, care: CareState | undefined, now: Date): boolean {
  if (!(signals.accuracyDrop || signals.slower || signals.dueHeavy)) return false;
  if (active(care?.reduceUntil, now) || active(care?.holidayUntil, now)) return false;
  if (care?.lastAskedAt && now.getTime() - Date.parse(care.lastAskedAt) < ASK_GAP_DAYS * DAY_MS) return false;
  return true;
}

// Holiday → 0; reducing → round(base × factor); otherwise base.
export function effectiveDailyWords(base: number, care: CareState | undefined, now: Date): number {
  if (active(care?.holidayUntil, now)) return 0;
  if (active(care?.reduceUntil, now)) return Math.round(base * (care?.reduceFactor ?? 0.5));
  return base;
}
