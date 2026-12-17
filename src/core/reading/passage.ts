import type { LearnEvent } from "../model/learner";

// 「生字集短文」 (規劃書 19 step 5), pure parts: the five colour stages by
// cumulative correct answers, counting them, finding the liked words in the
// AI's passage, and which words the 單字 tab asks.

export const PASSAGE_STAGES = [1, 3, 5, 7, 9] as const;

// <1 → 0 (underline only), 1–2 → 1, 3–4 → 2, 5–6 → 3, 7–8 → 4, ≥9 → 5.
// Never goes back: it reads a running total of correct answers.
export function passageStage(correct: number): 0 | 1 | 2 | 3 | 4 | 5 {
  let n = 0;
  for (const s of PASSAGE_STAGES) if (correct >= s) n++;
  return n as 0 | 1 | 2 | 3 | 4 | 5;
}

// Correct vocab answers per word, all time.
export function correctCounts(
  events: readonly Pick<LearnEvent, "track" | "focus" | "result">[],
  ids: ReadonlySet<string>
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.track !== "vocab" || e.focus.kind !== "word" || e.result !== "correct") continue;
    if (!ids.has(e.focus.id)) continue;
    out.set(e.focus.id, (out.get(e.focus.id) ?? 0) + 1);
  }
  return out;
}

export type PassageSeg = { text: string } | { text: string; id: string };

const BOLD_RE = /\*\*([^*]+?)\*\*/g;
const MAX_SUFFIX = 3;

// Same word, or a plain inflection of it (word + up to 3 letters:
// decade → decades, budget → budgeted). Irregular forms don't match.
function matches(bold: string, word: string): boolean {
  const b = bold.trim().toLowerCase();
  const w = word.trim().toLowerCase();
  if (!w) return false;
  if (b === w) return true;
  if (!b.startsWith(w)) return false;
  const rest = b.slice(w.length);
  return rest.length <= MAX_SUFFIX && /^[a-z]+$/.test(rest);
}

function pick(bold: string, words: readonly { id: string; word: string }[]): string | null {
  const b = bold.trim().toLowerCase();
  const exact = words.find((w) => w.word.trim().toLowerCase() === b);
  if (exact) return exact.id;
  let best: { id: string; len: number } | null = null;
  for (const w of words) {
    if (!matches(bold, w.word)) continue;
    const len = w.word.trim().length;
    if (!best || len > best.len) best = { id: w.id, len };
  }
  return best?.id ?? null;
}

// **bold** pieces that are one of the words become `{ text, id }`; the rest
// (including bold that matches nothing, without its **) is plain text.
export function markPassage(paragraph: string, words: readonly { id: string; word: string }[]): PassageSeg[] {
  const out: PassageSeg[] = [];
  const plain = (s: string) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (last && !("id" in last)) last.text += s;
    else out.push({ text: s });
  };
  let at = 0;
  for (const m of paragraph.matchAll(BOLD_RE)) {
    const i = m.index ?? 0;
    plain(paragraph.slice(at, i));
    const id = pick(m[1], words);
    if (id) out.push({ text: m[1], id });
    else plain(m[1]);
    at = i + m[0].length;
  }
  plain(paragraph.slice(at));
  return out;
}

// Code fences and # headings dropped, split on blank lines.
export function passageParagraphs(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .filter((l) => !/^\s*```/.test(l) && !/^\s*#{1,6}\s/.test(l));
  return lines
    .join("\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

// The words the 單字 tab asks: the ticked ones still in the note, else the
// whole note.
export function quizScopeOf(checked: readonly string[], scope: ReadonlySet<string>): Set<string> {
  const hit = checked.filter((id) => scope.has(id));
  return hit.length ? new Set(hit) : new Set(scope);
}
