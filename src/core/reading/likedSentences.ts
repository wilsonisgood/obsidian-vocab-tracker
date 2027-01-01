// 規劃書 20: the sentences of a note that hold a hearted word, and what to
// play for them. Pure: markdown → paragraphs (with line and time stamp) →
// one sentence per word → play items. No DOM, no obsidian.

import type { VocabSource } from "../model/entry";
import { segmentText } from "../wordlists/scan";
import { vocabLookup } from "../wordlists/vocabLookup";
import { cleanProse, splitVerbatim, unwrapQuotes } from "./storyScramble";

export interface NotePara {
  line: number; // 0-based in the file, frontmatter included
  start: number | null; // %%rf:<seconds>%%
  end: number | null; // the next stamped paragraph's start; null = file end
  text: string;
  sentences: string[];
  verbatim: string[]; // the same ones with their quotes: the paragraph as written
}

// The paragraph in pieces; `picked` = a chosen sentence.
export interface ParaPart {
  text: string;
  picked: boolean;
}

export interface LikedWord {
  word: string;
  source?: VocabSource | null;
}

// One paragraph with at least one chosen sentence: played once.
export interface SentenceItem {
  line: number;
  start: number | null;
  end: number | null;
  sentences: string[]; // in the paragraph's order
  parts: ParaPart[]; // the whole paragraph, as the recording reads it
}

export interface PlayItem {
  path: string;
  line: number;
  title: string; // chapter name
  audio: string | null; // null = system voice
  start: number | null;
  end: number | null;
  sentences: string[];
  parts: ParaPart[]; // what the list shows
  text: string; // what the system voice reads
}

const STAMP = /%%rf:\s*(\d+(?:\.\d+)?)\s*%%/;

// Same rules as storyScramble's noteParagraphs, keeping line and stamp.
export function parseNoteParagraphs(markdown: string): NotePara[] {
  const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(markdown)?.[0] ?? "";
  const first = fm ? fm.replace(/\r?\n$/, "").split("\n").length : 0;
  const lines = markdown.split(/\r?\n/);
  const out: NotePara[] = [];
  let fence = false;
  for (let i = first; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence || /^\s*#{1,6}\s/.test(raw) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) continue;
    const text = cleanProse(raw);
    if (!/[A-Za-z]/.test(text)) continue;
    const stamp = STAMP.exec(raw);
    const verbatim = splitVerbatim(text);
    out.push({ line: i, start: stamp ? Number(stamp[1]) : null, end: null, text, sentences: verbatim.map(unwrapQuotes), verbatim });
  }
  // The closing "Source: …" line isn't part of the story.
  if (/^Source\s*[:：]/i.test(out[out.length - 1]?.text ?? "")) out.pop();
  let next: number | null = null;
  for (let i = out.length - 1; i >= 0; i--) {
    const p = out[i];
    if (p.start === null) continue;
    p.end = next !== null && next > p.start ? next : null;
    next = p.start;
  }
  return out;
}

const keyOf = (word: string) => word.trim().toLowerCase();

// One sentence per hearted word: where it was hearted (nearest to
// source.line, which drifts with frontmatter edits), else its first
// appearance. Sentences of one paragraph make one item.
export function pickSentences(
  path: string,
  paras: readonly NotePara[],
  words: readonly LikedWord[],
  inflections: boolean
): SentenceItem[] {
  const lookup = vocabLookup(new Set(words.map((w) => keyOf(w.word))), inflections);
  const found = new Map<string, { p: number; s: number }[]>();
  paras.forEach((para, p) => {
    para.sentences.forEach((sentence, s) => {
      for (const seg of segmentText(sentence, lookup) ?? []) {
        if (typeof seg === "string") continue;
        const list = found.get(seg.tags[0]);
        if (list) list.push({ p, s });
        else found.set(seg.tags[0], [{ p, s }]);
      }
    });
  });
  const chosen = new Map<number, Set<number>>();
  for (const [word, spots] of found) {
    const here = words.find((w) => keyOf(w.word) === word && w.source?.path === path)?.source;
    let spot = spots[0];
    if (here) {
      const away = (x: { p: number }) => Math.abs(paras[x.p].line - here.line);
      for (const x of spots) if (away(x) < away(spot)) spot = x;
    }
    const set = chosen.get(spot.p);
    if (set) set.add(spot.s);
    else chosen.set(spot.p, new Set([spot.s]));
  }
  return [...chosen.keys()]
    .sort((a, b) => a - b)
    .map((p) => {
      const { line, start, end, sentences, verbatim } = paras[p];
      const picked = chosen.get(p)!;
      return {
        line,
        start,
        end,
        sentences: sentences.filter((_, s) => picked.has(s)),
        parts: verbatim.map((text, s) => ({ text, picked: picked.has(s) })),
      };
    });
}

// The recording to use; HLS (TED) can't be played here.
export function playableAudio(url: unknown): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  return /\.m3u8$/i.test(url.trim().split(/[?#]/)[0]) ? null : url.trim();
}

export function playItems(
  path: string,
  title: string,
  frontmatter: Record<string, unknown> | null | undefined,
  items: readonly SentenceItem[]
): PlayItem[] {
  const audio = playableAudio(frontmatter?.["rf-audio"]);
  return items.map((i) => ({
    path,
    title,
    line: i.line,
    start: i.start,
    end: i.end,
    audio: i.start === null ? null : audio,
    sentences: i.sentences,
    parts: i.parts,
    text: i.sentences.join(" "),
  }));
}
