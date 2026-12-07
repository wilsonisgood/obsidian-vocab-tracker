import { buildCards, type CardEntry, type CardView } from "../../core/buddy/cards";
import type { GoalRecord } from "../../core/goals/model";
import { topicLogKey, type TopicLogEntry } from "../../core/learner/topicLog";
import type { TopicCard } from "../../core/model/learner";
import { buddyCard, parseUnderstanding, type BuddyCardInput } from "../ai/tasks/buddyCard";
import type { LearnAi } from "../learn/ports";

// 知識點卡 (規劃書 18 §6.2 ③): rewrites 「你現在的理解」 once 3 new harvests
// have piled up, and keeps the learner's edits (rename, hide, merge) on the
// stored TopicCard. The cards themselves are computed (core/buddy/cards.ts).

export const REWRITE_BATCH = 3; // rewriteDue() touches at most this many cards
const SECTION_MAX = 400; // chars of one daily-note section sent to the AI

export interface CardStorePort {
  topicLog(): readonly TopicLogEntry[];
  topicCards(): readonly TopicCard[];
  upsertTopicCard(c: TopicCard): void;
}

export interface CardServiceDeps {
  ai: LearnAi;
  learner: CardStorePort;
  goals(): readonly GoalRecord[];
  // Knowledge-point key → readable name (grammar topic title, word, sense…).
  label(key: string): string;
  aiReady(): boolean;
  // The 「這次的收穫」 text of one tidied batch in the daily note; undefined
  // when the note or the section is gone.
  readNoteSection?(notePath: string, threadId: string, start: number): Promise<string | undefined>;
  clock?: () => Date;
}

const shortDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

export class CardService {
  private clock: () => Date;
  private busy = new Set<string>();

  constructor(private deps: CardServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  views(): CardView[] {
    const { learner } = this.deps;
    return buildCards(learner.topicLog(), learner.topicCards(), this.deps.goals(), this.deps.label);
  }

  isRewriting(key: string): boolean {
    return this.busy.has(key);
  }

  // Writes 「你現在的理解」 for one card. Throws when the AI call fails (the
  // old understanding stays); resolves quietly when the card is gone or busy.
  async rewrite(key: string): Promise<void> {
    if (this.busy.has(key)) return;
    const view = this.views().find((v) => v.key === key);
    if (!view || !view.entries.length) return;
    this.busy.add(key);
    try {
      const log = new Map(this.deps.learner.topicLog().map((e) => [topicLogKey(e), e]));
      const harvests: string[] = [];
      for (const entry of view.entries) harvests.push(await this.harvestText(entry, log.get(topicLogKey(entry))));
      const input: BuddyCardInput = { title: view.title, harvests, ...(view.understanding ? { previous: view.understanding } : {}) };
      const r = await this.deps.ai.run(buddyCard, input, { threadId: `buddy:card:${key}` });
      const understanding = parseUnderstanding(r.text);
      if (!understanding) throw new Error("empty understanding");
      this.patch(key, { understanding, basedOn: view.entries.length, at: this.clock().toISOString() });
    } finally {
      this.busy.delete(key);
    }
  }

  // Background pass: the cards whose new harvests reached the threshold, at
  // most `limit` of them per call. A failing card doesn't stop the others.
  async rewriteDue(limit = REWRITE_BATCH): Promise<string[]> {
    if (!this.deps.aiReady()) return [];
    const due = this.views().filter((v) => v.needsRewrite && !v.hidden && !this.busy.has(v.key)).slice(0, limit);
    const done: string[] = [];
    for (const v of due) {
      try {
        await this.rewrite(v.key);
        done.push(v.key);
      } catch (e) {
        console.error("Vocab Tracker: couldn't rewrite a knowledge card", v.key, e);
      }
    }
    return done;
  }

  rename(key: string, title: string): void {
    const t = title.trim();
    const card = this.stored(key);
    if (t) this.patch(key, { title: t });
    else if (card?.title) this.patch(key, { title: undefined });
  }

  hide(key: string, hidden: boolean): void {
    this.patch(key, { hidden: hidden || undefined });
  }

  // Folds `from` into `into`; false when that would make a loop or does nothing.
  merge(from: string, into: string): boolean {
    const target = this.resolve(into);
    if (from === target || this.resolve(from) === target) return false;
    this.patch(from, { mergedInto: target });
    return true;
  }

  private resolve(key: string): string {
    const m = new Map(this.deps.learner.topicCards().filter((c) => c.mergedInto).map((c) => [c.key, c.mergedInto!]));
    const seen = new Set<string>();
    let k = key;
    while (m.has(k) && !seen.has(k)) {
      seen.add(k);
      k = m.get(k)!;
    }
    return k;
  }

  private stored(key: string): TopicCard | undefined {
    return this.deps.learner.topicCards().find((c) => c.key === key);
  }

  // Whole-card upsert: the merge rule is "newer updatedAt wins", so keep the
  // other fields and always move updatedAt forward.
  private patch(key: string, change: Partial<Omit<TopicCard, "key" | "updatedAt">>): void {
    const old = this.stored(key);
    const now = this.clock().getTime();
    const updatedAt = new Date(Math.max(now, old ? Date.parse(old.updatedAt) + 1 : 0)).toISOString();
    const next: TopicCard = { ...(old ?? { key }), ...change, key, updatedAt };
    for (const k of Object.keys(next) as (keyof TopicCard)[]) if (next[k] === undefined) delete next[k];
    this.deps.learner.upsertTopicCard(next);
  }

  private async harvestText(entry: CardEntry, log: TopicLogEntry | undefined): Promise<string> {
    const lines = [`${shortDay(entry.at)} 話題：${log?.topics.join("、") || "（沒有標題）"}`];
    if (entry.notePath && this.deps.readNoteSection) {
      const text = await this.deps.readNoteSection(entry.notePath, entry.threadId, entry.start).catch(() => undefined);
      if (text?.trim()) lines.push(text.trim().slice(0, SECTION_MAX));
    }
    return lines.join("\n");
  }
}

