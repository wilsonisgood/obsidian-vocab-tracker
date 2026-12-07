import type { QuestionRef } from "../../core/model/thread";

// 規劃書 18 P2 §4.3: the practice question on screen right now. The player
// and the flashcards report it here (keyed by their container element), so
// the floating orb can say "this question" when the learner asks about it.
// The element → question map is weak, the newest report wins.

const reports = new WeakMap<HTMLElement, { q: QuestionRef; seq: number }>();
// WeakMap can't be walked, so the elements are also kept (pruned on read).
const live = new Set<HTMLElement>();
const listeners = new Set<() => void>();
let seq = 0;

function emit(): void {
  for (const fn of [...listeners]) fn();
}

export function reportQuestion(el: HTMLElement, q: QuestionRef): void {
  reports.set(el, { q, seq: ++seq });
  live.add(el);
  emit();
}

export function clearQuestion(el: HTMLElement): void {
  reports.delete(el);
  live.delete(el);
  emit();
}

// The newest report whose element is still connected and inside `within`.
export function currentQuestion(within: HTMLElement): QuestionRef | undefined {
  let best: { q: QuestionRef; seq: number } | undefined;
  for (const el of [...live]) {
    const r = reports.get(el);
    if (!r || !el.isConnected) {
      live.delete(el);
      continue;
    }
    if (!within.contains(el)) continue;
    if (!best || r.seq > best.seq) best = r;
  }
  return best?.q;
}

export function onQuestionChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
