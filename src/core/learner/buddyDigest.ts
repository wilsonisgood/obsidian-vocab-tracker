// 「這次的收穫」: what the AI distils from eight buddy question-answer
// groups when they are tidied into a note. Parsing is forgiving: a missing
// field is just empty. Pure.
import { BUDDY_MEMORY_KINDS, MAX_MEMORY_PER_KIND, type BuddyMemory, type BuddyMemoryKind } from "../model/learner";

export interface DigestCorrection {
  yours: string;
  better: string;
  why: string;
}
export interface DigestUnderstanding {
  subject: string;
  yours: string;
  ok: boolean;
  feedback: string;
}
export interface Digest {
  topics: string[];
  corrections: DigestCorrection[];
  understandings: DigestUnderstanding[];
  words: string[];
  // 規劃書 18 P2: ids picked from the knowledge-point list; absent when none.
  knowledge?: string[];
  // 規劃書 18 P3 長期記憶: motivation / likes / surprise taste / stress, each <= 30 chars.
  memory?: DigestMemory[];
}
export interface DigestMemory {
  kind: BuddyMemoryKind;
  text: string;
}
export const MEMORY_TEXT_MAX = 30;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown, max: number): string[] => {
  const out: string[] = [];
  for (const x of list(v)) {
    const s = str(x);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
};

// Unknown kinds and empty text are dropped; text is clipped to MEMORY_TEXT_MAX.
export function parseMemory(v: unknown): DigestMemory[] {
  const out: DigestMemory[] = [];
  for (const m of list(v)) {
    if (!isObj(m)) continue;
    const kind = m.kind as BuddyMemoryKind;
    const text = [...str(m.text)].slice(0, MEMORY_TEXT_MAX).join("");
    if (!BUDDY_MEMORY_KINDS.includes(kind) || !text) continue;
    if (!out.some((x) => x.kind === kind && x.text === text)) out.push({ kind, text });
  }
  return out;
}

// null when the text holds no JSON object.
export function parseDigest(text: string): Digest | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  const corrections: DigestCorrection[] = [];
  for (const c of list(raw.corrections)) {
    if (!isObj(c)) continue;
    const yours = str(c.yours);
    const better = str(c.better);
    if (yours && better) corrections.push({ yours, better, why: str(c.why) });
  }
  const understandings: DigestUnderstanding[] = [];
  for (const u of list(raw.understandings)) {
    if (!isObj(u)) continue;
    const subject = str(u.subject);
    const yours = str(u.yours);
    if (subject && yours) understandings.push({ subject, yours, ok: u.ok === true, feedback: str(u.feedback) });
  }
  const knowledge = strings(raw.knowledge, 12);
  const memory = parseMemory(raw.memory);
  return {
    topics: strings(raw.topics, 3),
    corrections,
    understandings,
    words: strings(raw.words, 20),
    ...(knowledge.length ? { knowledge } : {}),
    ...(memory.length ? { memory } : {}),
  };
}

export function digestIsEmpty(d: Digest): boolean {
  return !d.topics.length && !d.corrections.length && !d.understandings.length && !d.words.length && !d.memory?.length;
}

// Adds new notes to the stored memory: an identical text is only refreshed,
// and each kind keeps its newest MAX_MEMORY_PER_KIND (oldest dropped).
export function appendMemory(prev: BuddyMemory | undefined, incoming: readonly DigestMemory[], now: Date): BuddyMemory {
  const at = now.toISOString();
  const notes = [...(prev?.notes ?? [])];
  for (const m of incoming) {
    const i = notes.findIndex((n) => n.kind === m.kind && n.text === m.text);
    if (i >= 0) notes.splice(i, 1);
    notes.push({ kind: m.kind, text: m.text, at });
  }
  const count = new Map<string, number>();
  const keep: BuddyMemory["notes"] = [];
  for (let i = notes.length - 1; i >= 0; i--) {
    const c = count.get(notes[i].kind) ?? 0;
    if (c >= MAX_MEMORY_PER_KIND) continue;
    count.set(notes[i].kind, c + 1);
    keep.unshift(notes[i]);
  }
  return { notes: keep, updatedAt: at };
}

// A surprise vote as one line of memory (e.g. 喜歡詩詞).
const SURPRISE_ZH = { joke: "笑話", quote: "引經據典", poem: "詩詞", song: "歌曲" } as const;
export function surpriseVoteMemory(kind: keyof typeof SURPRISE_ZH, verdict: "like" | "less"): DigestMemory {
  return { kind: "surprise", text: verdict === "like" ? `喜歡${SURPRISE_ZH[kind]}` : `${SURPRISE_ZH[kind]}少一點就好` };
}
