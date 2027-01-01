// 規劃書 19 §1.6: 拼句 of a story note. Pure parts: sentences out of the
// note's markdown (only those with a hearted word), phrase chunks by rule
// (no AI), the shuffle, the verdict, the question that's recorded and which
// stage a sentence is at. No DOM, no obsidian.

import type { LearnEvent } from "../model/learner";
import type { PracticeQuestion } from "../model/practice";
import { sha1 } from "../text/hash";
import { segmentText, type Lookup } from "../wordlists/scan";
import { shuffled } from "./storyCloze";

export const SCRAMBLE_MIN_WORDS = 8;
export const SCRAMBLE_MAX_WORDS = 18;
// 2026-12-17 使用者：6 → 5（6 塊時 Ch.1 只有 1 句出得來）。
export const SCRAMBLE_MIN_CHUNKS = 5;
export const SCRAMBLE_MAX_CHUNKS = 8;
// Right answers of stage 1 (the same sentence) before it turns into stage 2.
export const SCRAMBLE_STAGE2_AT = 2;
export const SCRAMBLE_BLANK = "____";
export const SCRAMBLE_JOIN = " / ";

// ── Sentences ───────────────────────────────────────────────────

// The note's prose paragraphs, markup taken off: frontmatter, %%rf:…%%
// comments, headings, images, links, ==, ** and * marks.
export function noteParagraphs(markdown: string): string[] {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "");
  const out: string[] = [];
  let fence = false;
  for (const raw of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence || /^\s*#{1,6}\s/.test(raw) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) continue;
    const line = cleanProse(raw);
    if (/[A-Za-z]/.test(line)) out.push(line);
  }
  return out;
}

export function cleanProse(raw: string): string {
  return raw
    .replace(/%%[\s\S]*?%%/g, " ")
    .replace(/\s\^[A-Za-z0-9-]+\s*$/, "") // a block id: every paragraph discussed with the AI has one (^vt-…)
    .replace(/!\[\[[^\]]*\]\]/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s*>+\s?/, "")
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+/, "")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s("“‘])\*([^*]+)\*(?=[\s.,;:!?)"”’]|$)/g, "$1$2")
    .replace(/(^|[\s("“‘])_([^_]+)_(?=[\s.,;:!?)"”’]|$)/g, "$1$2")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const ABBREV = /^(mr|mrs|ms|dr|st|prof|sr|jr|vs|etc|mt|gen|col|capt|lt|sgt|rev|e\.g|i\.e|[a-z])$/i;

export function splitSentences(paragraph: string): string[] {
  return splitVerbatim(paragraph).map(unwrapQuotes);
}

// As written, quotes untouched: joined by " " they give the paragraph back.
export function splitVerbatim(paragraph: string): string[] {
  const toks = paragraph.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur: string[] = [];
  toks.forEach((tok, i) => {
    cur.push(tok);
    const m = /^(.*?)[.!?]+["'”’)\]]*$/.exec(tok);
    if (!m) return;
    const next = toks[i + 1];
    const isAbbrev = /\.$/.test(tok) && !/[!?]/.test(tok) && ABBREV.test(m[1].replace(/^["'“‘(]+/, ""));
    if (isAbbrev) return;
    if (next !== undefined && !/^["'“‘([]*[A-Z]/.test(next)) return;
    out.push(cur.join(" "));
    cur = [];
  });
  if (cur.length) out.push(cur.join(" "));
  return out;
}

// "Come in," she said stays; "Come in." loses its wrapping quotes; a quote
// left without its pair (a sentence that starts or ends a longer quotation,
// e.g. `…bowls, photographs."`) is dropped.
export function unwrapQuotes(s: string): string {
  const m = /^["“]([^"“”]*)["”]$/.exec(s);
  if (m) return m[1];
  const n = (s.match(/["“”]/g) ?? []).length;
  if (n % 2 === 0) return s;
  if (/^["“]/.test(s)) return s.replace(/^["“]\s*/, "");
  if (/["”]$/.test(s)) return s.replace(/\s*["”]$/, "");
  return s;
}

export function wordCount(s: string): number {
  return s.split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length;
}

export interface ScrambleSentence {
  text: string; // whitespace-normalised original
  seq: number; // among all sentences of the note
  chunks: string[]; // joined by " " they give `text`
  lemma: string; // the first hearted word in it
  surface: string; // …as it's written there
  at: number; // …and where (char offset in `text`)
}

// The first hearted word of a sentence (inflected forms included, via `lookup`).
export function firstLiked(text: string, lookup: Lookup): { lemma: string; surface: string; at: number } | null {
  const segs = segmentText(text, lookup);
  if (!segs) return null;
  let at = 0;
  for (const s of segs) {
    if (typeof s === "string") at += s.length;
    else return { lemma: s.tags[0], surface: s.word, at };
  }
  return null;
}

// Every sentence of the note that is 8–18 words, has a hearted word and can
// be cut into 5–8 chunks; in the note's order.
export function extractScrambleSentences(markdown: string, lookup: Lookup): ScrambleSentence[] {
  const out: ScrambleSentence[] = [];
  const seen = new Set<string>();
  let seq = 0;
  for (const par of noteParagraphs(markdown)) {
    for (const raw of splitSentences(par)) {
      const text = raw.replace(/\s+/g, " ").trim();
      const n = seq++;
      const wc = wordCount(text);
      if (wc < SCRAMBLE_MIN_WORDS || wc > SCRAMBLE_MAX_WORDS || seen.has(text)) continue;
      if (/[㐀-鿿]/.test(text)) continue;
      const hit = firstLiked(text, lookup);
      if (!hit) continue;
      const chunks = chunkSentence(text);
      if (!chunks) continue;
      seen.add(text);
      out.push({ text, seq: n, chunks, ...hit });
    }
  }
  return out;
}

// ── Chunks ──────────────────────────────────────────────────────

const PREPOSITIONS = "in on at by for with from of to into onto over under through across after before during about against between among without within toward towards behind beside beyond near along around above below up down off out upon past until since like than";
const CONJUNCTIONS = "and but or so yet because although though while when whenever if unless as that";
const RELATIVES = "which who whom whose where why how what";
const DETERMINERS = "a an the this these those his her their its my our your some any each every no";
const BREAK_WORDS = new Set(`${PREPOSITIONS} ${CONJUNCTIONS} ${RELATIVES} ${DETERMINERS}`.split(" "));

const bare = (tok: string) => tok.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");

// Cut before a preposition, conjunction, article / determiner or relative
// word (not between two of them: "in the" stays together) and after a
// comma / semicolon / colon / dash, then merge the two shortest neighbours
// until at most 8 are left. null = can't make 5–8.
export function chunkSentence(text: string): string[] | null {
  const toks = text.split(/\s+/).filter(Boolean);
  if (toks.length === 0) return null;
  let chunks: string[][] = [[toks[0]]];
  for (let i = 1; i < toks.length; i++) {
    const afterPunct = /[,;:—–]$/.test(toks[i - 1]) || toks[i - 1] === "-";
    const cut = afterPunct || (BREAK_WORDS.has(bare(toks[i])) && !BREAK_WORDS.has(bare(toks[i - 1])));
    if (cut) chunks.push([toks[i]]);
    else chunks[chunks.length - 1].push(toks[i]);
  }
  while (chunks.length > SCRAMBLE_MAX_CHUNKS) {
    let best = 0;
    let bestSize = Infinity;
    for (let i = 0; i + 1 < chunks.length; i++) {
      const size = chunks[i].length + chunks[i + 1].length;
      if (size < bestSize) {
        bestSize = size;
        best = i;
      }
    }
    chunks = [...chunks.slice(0, best), [...chunks[best], ...chunks[best + 1]], ...chunks.slice(best + 2)];
  }
  if (chunks.length < SCRAMBLE_MIN_CHUNKS) return null;
  return chunks.map((c) => c.join(" "));
}

// ── Shuffle and verdict ─────────────────────────────────────────

export interface ScrambleChunk {
  id: string;
  text: string;
}

export function chunkOptions(chunks: readonly string[]): ScrambleChunk[] {
  return chunks.map((text, i) => ({ id: `c${i}`, text }));
}

// The chunks in a fixed (by `seed`) order that is never the right one.
export function shuffleChunks(chunks: readonly ScrambleChunk[], seed: string): ScrambleChunk[] {
  const right = chunks.map((c) => c.text).join(" ");
  for (let n = 0; n < 20; n++) {
    const out = shuffled(chunks, n === 0 ? seed : `${seed}|${n}`);
    if (out.map((c) => c.text).join(" ") !== right) return out;
  }
  // Every chunk the same text (or very bad luck): rotate by one.
  return [...chunks.slice(1), chunks[0]];
}

// `placed` = chunk ids in the learner's order. Equal chunk texts swap freely.
export function isScrambleRight(chunks: readonly ScrambleChunk[], placed: readonly string[]): boolean {
  if (placed.length !== chunks.length) return false;
  const text = new Map(chunks.map((c) => [c.id, c.text]));
  const got = placed.map((id) => text.get(id));
  return got.every((g, i) => g !== undefined && g === chunks[i].text);
}

export const placedText = (chunks: readonly ScrambleChunk[], placed: readonly string[]): string[] =>
  placed.map((id) => chunks.find((c) => c.id === id)?.text ?? "");

// LearnEvent.given: the chunks in the learner's order (plus the picked word in stage 2).
export function scrambleGiven(texts: readonly string[], picked?: string): string {
  return texts.join(SCRAMBLE_JOIN) + (picked !== undefined ? `${SCRAMBLE_JOIN}[${picked}]` : "");
}

// ── Questions and stages ────────────────────────────────────────

export function scrambleIds(path: string, text: string): { s1: string; s2: string } {
  const h = sha1(`${path}|${text}`);
  return { s1: `scramble:${h}`, s2: `scramble2:${h}` };
}

// Stage-1 right answers of the same sentence.
export function stage1Correct(events: readonly Pick<LearnEvent, "questionId" | "result">[], s1Id: string): number {
  let n = 0;
  for (const e of events) if (e.questionId === s1Id && e.result === "correct") n++;
  return n;
}

export const scrambleStageOf = (correct: number): 1 | 2 => (correct >= SCRAMBLE_STAGE2_AT ? 2 : 1);

// Sentences not done this round: those with fewer than 2 right answers
// first, each group in the note's order.
export function orderScramble<T extends { seq: number }>(items: readonly T[], correct: (s: T) => number, done: (s: T) => boolean): T[] {
  return items
    .filter((s) => !done(s))
    .map((s) => ({ s, late: correct(s) >= SCRAMBLE_STAGE2_AT ? 1 : 0 }))
    .sort((a, b) => a.late - b.late || a.s.seq - b.s.seq)
    .map((x) => x.s);
}

// Stage 2: the chunk with the hearted word has it replaced by ____.
export function blankChunks(s: Pick<ScrambleSentence, "chunks" | "surface" | "at">): string[] {
  let start = 0;
  return s.chunks.map((c) => {
    const from = s.at - start;
    start += c.length + 1;
    if (from < 0 || from + s.surface.length > c.length) return c;
    return c.slice(0, from) + SCRAMBLE_BLANK + c.slice(from + s.surface.length);
  });
}

export function blankText(s: Pick<ScrambleSentence, "text" | "surface" | "at">): string {
  return s.text.slice(0, s.at) + SCRAMBLE_BLANK + s.text.slice(s.at + s.surface.length);
}

// The question that's recorded (規劃書 19 §1.6). `text` is the whole
// original sentence for both stages (錯題區 shows it as 正確答案); stage 2's
// blank is in its chunk options. `explanation` stays empty so 錯題區 asks the
// AI for one when the learner opens it.
export function buildScrambleQuestion(o: {
  path: string;
  scene: string;
  stage: 1 | 2;
  sentence: ScrambleSentence;
  focusId: string;
  now: string;
}): PracticeQuestion {
  const { sentence: s } = o;
  const ids = scrambleIds(o.path, s.text);
  const stage2 = o.stage === 2;
  const opts = chunkOptions(stage2 ? blankChunks(s) : s.chunks);
  return {
    id: stage2 ? ids.s2 : ids.s1,
    track: "vocab",
    scenario: { id: `scramble:${o.path}`, scene: o.scene, seq: s.seq },
    kind: "scramble",
    text: s.text,
    options: opts,
    answerId: opts.map((c) => c.id).join(","),
    explanation: "",
    focus: { kind: "word", id: o.focusId },
    createdAt: o.now,
    updatedAt: o.now,
  };
}
