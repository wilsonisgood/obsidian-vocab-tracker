import type { LearnEvent } from "../model/learner";

// 作答時間 (規劃書 17 §2.13): only a familiarity hint for the AI. Never
// shown on screen, never used for mastery. Pure.
//
// Recording rules (the event's `ms` is left out, the answer still counts):
// - the learner left the app / window while the question was up (the
//   player's AnswerTimer);
// - over MAX_ANSWER_MS;
// - over OUTLIER_FACTOR × this question type's current average, once that
//   average rests on a full PACE_WINDOW of answers.

export const PACE_WINDOW = 15;
export const MAX_ANSWER_MS = 3 * 60_000;
export const OUTLIER_FACTOR = 5;

// Times one question on screen. `interrupt()` (blur / hidden) spoils the
// current one; `stop` hands back its ms, or undefined when there is none.
export class AnswerTimer {
  private id: string | null = null;
  private startedAt = 0;
  private spoiled = false;

  start(id: string, now: number): void {
    if (this.id === id) return;
    this.id = id;
    this.startedAt = now;
    this.spoiled = false;
  }

  interrupt(): void {
    if (this.id) this.spoiled = true;
  }

  stop(id: string, now: number): number | undefined {
    if (this.id !== id) return undefined;
    const ms = now - this.startedAt;
    const ok = !this.spoiled && ms > 0 && ms <= MAX_ANSWER_MS;
    this.id = null;
    return ok ? Math.round(ms) : undefined;
  }
}

function timed(events: readonly LearnEvent[], qtype: string): number[] {
  const out: number[] = [];
  for (const e of events) if (e.qtype === qtype && typeof e.ms === "number" && e.ms > 0) out.push(e.ms);
  return out;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// The `ms` to store for a new answer (events oldest first), or undefined.
export function acceptAnswerMs(ms: number | undefined, qtype: string | undefined, events: readonly LearnEvent[]): number | undefined {
  if (ms === undefined || !qtype || !Number.isFinite(ms) || ms <= 0 || ms > MAX_ANSWER_MS) return undefined;
  const past = timed(events, qtype);
  if (past.length >= PACE_WINDOW && ms > OUTLIER_FACTOR * mean(past.slice(-PACE_WINDOW))) return undefined;
  return Math.round(ms);
}

export interface AnswerPace {
  qtype: string;
  // Average of the latest PACE_WINDOW timed answers (fewer when that's all
  // there is), and of the PACE_WINDOW before them when there's a full set.
  avgMs: number;
  n: number;
  prevAvgMs?: number;
}

// Per question type, most-answered first. Events oldest first.
export function answerPace(events: readonly LearnEvent[]): AnswerPace[] {
  const types = [...new Set(events.filter((e) => e.qtype && typeof e.ms === "number").map((e) => e.qtype!))];
  const out: AnswerPace[] = [];
  for (const qtype of types) {
    const all = timed(events, qtype);
    if (!all.length) continue;
    const last = all.slice(-PACE_WINDOW);
    const p: AnswerPace = { qtype, avgMs: mean(last), n: last.length };
    const prev = all.slice(-2 * PACE_WINDOW, -PACE_WINDOW);
    if (prev.length === PACE_WINDOW) p.prevAvgMs = mean(prev);
    out.push(p);
  }
  return out.sort((a, b) => b.n - a.n || (a.qtype < b.qtype ? -1 : 1));
}

const QTYPE_NAMES: Record<string, string> = {
  choice: "選填空",
  "find-error": "找錯",
  paraphrase: "換句話說",
  "which-sense": "哪個意思",
  "same-sense": "同一個意思",
  "pick-word": "選單字",
  "story-scramble": "拼句",
  "story-cloze": "挖空",
};

export function qtypeName(qtype: string): string {
  return QTYPE_NAMES[qtype] ?? qtype;
}

const sec = (ms: number) => Math.max(1, Math.round(ms / 1000));

// 「選填空：最近 15 題平均 14 秒（上一組 19 秒）」, one per type, for prompts.
export function paceLines(pace: readonly AnswerPace[]): string[] {
  return pace.map((p) => {
    const prev = p.prevAvgMs !== undefined ? `（上一組 ${sec(p.prevAvgMs)} 秒）` : "";
    return `${qtypeName(p.qtype)}：最近 ${p.n} 題平均 ${sec(p.avgMs)} 秒${prev}`;
  });
}

// Puts qtype / ms on a new answer event (ms only when it counts).
export function stampPace(e: LearnEvent, opts: { ms?: number; qtype?: string }, events: readonly LearnEvent[]): void {
  if (!opts.qtype) return;
  e.qtype = opts.qtype;
  const ms = acceptAnswerMs(opts.ms, opts.qtype, events);
  if (ms !== undefined) e.ms = ms;
}
