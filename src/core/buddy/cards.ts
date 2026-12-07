// 知識點卡 (規劃書 18 §6.2 ③): the cards are computed from topicLog (what each
// tidied batch touched), goals (where it shows up) and the learner's stored
// TopicCard edits (name, hide, merge, AI understanding). Pure.
import type { GoalRecord } from "../goals/model";
import { localDayOf } from "../learner/reading";
import { topicLogKey, type TopicLogEntry } from "../learner/topicLog";
import type { FocusRef, TopicCard } from "../model/learner";

export const FREE_TOPIC_MIN = 3; // a free-text topic becomes a card at the 3rd time
export const REWRITE_AFTER = 3; // new harvests before the understanding is rewritten

export interface CardEntry {
  at: string;
  threadId: string;
  start: number;
  notePath?: string;
}
export interface CardView {
  key: string;
  title: string;
  entries: CardEntry[]; // oldest first
  where: { goalId: string; stageId: string }[];
  understanding?: string;
  needsRewrite: boolean;
  hidden: boolean;
}

export function refKey(ref: FocusRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function freeSlug(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, "-");
}

// Which card keys one log entry belongs to, and the original text of its free topics.
function entryKeys(e: TopicLogEntry, freeCount: ReadonlyMap<string, number>): string[] {
  const keys = new Set<string>(e.refs.map(refKey));
  for (const t of e.topics) {
    const slug = freeSlug(t);
    if (slug && (freeCount.get(slug) ?? 0) >= FREE_TOPIC_MIN) keys.add(`free:${slug}`);
  }
  return [...keys];
}

function resolveMerge(key: string, merged: ReadonlyMap<string, string>): string {
  const seen = new Set<string>();
  let k = key;
  while (merged.has(k) && !seen.has(k)) {
    seen.add(k);
    k = merged.get(k)!;
  }
  return k;
}

function stagesUsing(key: string, goals: readonly GoalRecord[], label: (key: string) => string): { goalId: string; stageId: string }[] {
  const out: { goalId: string; stageId: string }[] = [];
  const colon = key.indexOf(":");
  const kind = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (kind === "free" || colon < 0) return out;
  const word = kind === "word" ? label(key).trim().toLowerCase() : "";
  for (const g of goals) {
    if (g.deletedAt) continue;
    for (const s of g.stages ?? []) {
      const hit = s.practices.some((p) => {
        if (kind === "grammar-objective" && p.kind === "grammar") return p.topicIds.includes(id.split("/")[0]);
        if (kind === "sense" && p.kind === "poly") return p.senseIds.includes(id);
        if (kind === "word" && p.kind === "vocab") return !!word && p.words.some((w) => w.toLowerCase() === word);
        return false;
      });
      if (hit) out.push({ goalId: g.id, stageId: s.id });
    }
  }
  return out;
}

export function buildCards(
  log: readonly TopicLogEntry[],
  cards: readonly TopicCard[],
  goals: readonly GoalRecord[],
  label: (key: string) => string
): CardView[] {
  // Free topics: count per entry (once each), keep the first spelling.
  const freeCount = new Map<string, number>();
  const freeText = new Map<string, string>();
  for (const e of log) {
    for (const slug of new Set(e.topics.map(freeSlug).filter(Boolean))) {
      freeCount.set(slug, (freeCount.get(slug) ?? 0) + 1);
      if (!freeText.has(slug)) freeText.set(slug, e.topics.find((t) => freeSlug(t) === slug)!.trim());
    }
  }
  const stored = new Map(cards.map((c) => [c.key, c]));
  const merged = new Map<string, string>();
  for (const c of cards) if (c.mergedInto && c.mergedInto !== c.key) merged.set(c.key, c.mergedInto);

  const members = new Map<string, Set<string>>(); // final key → original keys
  const entries = new Map<string, Map<string, CardEntry>>();
  for (const e of [...log].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    for (const k of entryKeys(e, freeCount)) {
      const final = resolveMerge(k, merged);
      if (!members.has(final)) members.set(final, new Set());
      members.get(final)!.add(k);
      if (!entries.has(final)) entries.set(final, new Map());
      entries.get(final)!.set(topicLogKey(e), { at: e.at, threadId: e.threadId, start: e.start, ...(e.notePath ? { notePath: e.notePath } : {}) });
    }
  }

  const out: CardView[] = [];
  for (const [key, list] of entries) {
    const card = stored.get(key);
    const keys = members.get(key)!;
    const where = new Map<string, { goalId: string; stageId: string }>();
    for (const k of keys) for (const w of stagesUsing(k, goals, label)) where.set(`${w.goalId}|${w.stageId}`, w);
    const slug = key.startsWith("free:") ? key.slice(5) : "";
    const fallback = key.startsWith("free:") ? freeText.get(slug) ?? slug : label(key);
    const view: CardView = {
      key,
      title: card?.title?.trim() || fallback,
      entries: [...list.values()],
      where: [...where.values()],
      needsRewrite: list.size - (card?.basedOn ?? 0) >= REWRITE_AFTER,
      hidden: card?.hidden === true,
    };
    if (card?.understanding) view.understanding = card.understanding;
    out.push(view);
  }
  // Busiest first, then by name.
  return out.sort((a, b) => b.entries.length - a.entries.length || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
}

export function cardsOfStage(views: readonly CardView[], goalId: string, stageId: string): CardView[] {
  return views.filter((v) => v.where.some((w) => w.goalId === goalId && w.stageId === stageId));
}

// The 依日期 view: log entries grouped by local day, newest day first.
export function cardsByDay(log: readonly TopicLogEntry[]): { day: string; entries: TopicLogEntry[] }[] {
  const days = new Map<string, TopicLogEntry[]>();
  for (const e of [...log].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const day = localDayOf(new Date(e.at));
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(e);
  }
  return [...days].map(([day, entries]) => ({ day, entries })).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}
