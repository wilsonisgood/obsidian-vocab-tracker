import { TypedEmitter } from "../../core/events";
import { answerPace, paceLines } from "../../core/learner/answerPace";
import { localDayOf } from "../../core/learner/reading";
import { lastGrammarAnswerAt, recentSessions, type PracticeSession } from "../../core/learner/recentPractice";
import type { GrammarNote, LearnEvent } from "../../core/model/learner";
import { grammarRecentNote, parseNote, type GrammarRecentNoteInput } from "../ai/tasks/grammarRecentNote";
import type { LearnAi } from "../learn/ports";

// Buddy 的話 on the grammar map (規劃書 17 §1.6／§4.4). Rewritten only when
// there's a grammar answer newer than the stored note, at most
// NOTES_PER_DAY times a local day; opening the map otherwise sends nothing.
// A failed call keeps the old note and isn't retried until a newer answer
// comes in.

export const NOTES_PER_DAY = 3;

export interface GrammarNoteStorePort {
  ensureLoaded(): Promise<void>;
  learnEvents(): LearnEvent[];
  grammarNote(): GrammarNote | undefined;
  setGrammarNote(note: GrammarNote): void;
}

export interface GrammarNoteServiceDeps {
  ai: LearnAi;
  learner: GrammarNoteStorePort;
  aiReady(): boolean;
  // buddyContext() text.
  background(): Promise<string>;
  topicTitle(id: string): string;
  // The right answer of a stored grammar question, for 「選了 X（正確：Y）」.
  answerOf(questionId: string): string | undefined;
  // Titles of topics due for review.
  dueTitles(): string[];
  clock?: () => Date;
}

export interface GrammarNoteEvents {
  // busy started / finished (failed = the call threw).
  "note:state": { busy: boolean; failed: boolean };
}

export type NoteDecision = "write" | "fresh" | "no-practice" | "ai-off" | "capped" | "failed-before";

export class GrammarNoteService {
  readonly events = new TypedEmitter<GrammarNoteEvents>();
  private clock: () => Date;
  private busy = false;
  // The newest answer a failed call was for: no retry until a newer one.
  private failedFor: string | null = null;

  constructor(private deps: GrammarNoteServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  ensureLoaded(): Promise<void> {
    return this.deps.learner.ensureLoaded();
  }

  isBusy(): boolean {
    return this.busy;
  }

  // The last call failed and nothing newer has been answered since.
  failed(): boolean {
    return this.failedFor !== null && this.failedFor === lastGrammarAnswerAt(this.deps.learner.learnEvents());
  }

  note(): GrammarNote | undefined {
    return this.deps.learner.grammarNote();
  }

  decide(): NoteDecision {
    const events = this.deps.learner.learnEvents();
    const last = lastGrammarAnswerAt(events);
    if (!last) return "no-practice";
    const note = this.note();
    if (note && Date.parse(note.basedOn) >= Date.parse(last)) return "fresh";
    if (!this.deps.aiReady()) return "ai-off";
    if (this.failedFor === last) return "failed-before";
    if (note && note.day === localDayOf(this.clock()) && note.count >= NOTES_PER_DAY) return "capped";
    return "write";
  }

  // Writes a new note when decide() says so. Resolves when done.
  async refresh(): Promise<void> {
    if (this.busy) return;
    await this.deps.learner.ensureLoaded();
    if (this.decide() !== "write") return;
    const events = this.deps.learner.learnEvents();
    const last = lastGrammarAnswerAt(events)!;
    this.busy = true;
    this.events.emit("note:state", { busy: true, failed: false });
    let failed = false;
    try {
      const input: GrammarRecentNoteInput = {
        sessions: this.describe(recentSessions(events)),
        pace: paceLines(answerPace(events)),
        due: this.deps.dueTitles(),
        background: await this.deps.background().catch(() => ""),
      };
      const r = await this.deps.ai.run(grammarRecentNote, input, { threadId: "grammar:recentNote" });
      const text = parseNote(r.text);
      if (!text) throw new Error("empty note");
      const now = this.clock();
      const day = localDayOf(now);
      const prev = this.note();
      this.deps.learner.setGrammarNote({ text, basedOn: last, at: now.toISOString(), day, count: prev?.day === day ? prev.count + 1 : 1 });
      this.failedFor = null;
    } catch (e) {
      failed = true;
      this.failedFor = last;
      console.error("Vocab Tracker: couldn't write the grammar note", e);
    } finally {
      this.busy = false;
      this.events.emit("note:state", { busy: false, failed });
    }
  }

  // 〔最近練習〕 text: one block per session, newest first.
  describe(sessions: readonly PracticeSession[]): string {
    return sessions
      .map((s, i) => {
        const lines = [`第 ${i + 1} 次（${localStamp(s.start)}）：共 ${s.answered} 題，對 ${s.correct} 題`];
        for (const t of s.topics) lines.push(`- ${this.deps.topicTitle(t.topicId)}：${t.answered} 題對 ${t.correct} 題`);
        const wrong = s.wrong.filter((w) => w.given).slice(0, 5);
        if (wrong.length) {
          lines.push("  答錯的地方：");
          for (const w of wrong) {
            const right = w.questionId ? this.deps.answerOf(w.questionId) : undefined;
            const tag = w.errorTag ? `，${w.errorTag}` : "";
            lines.push(`  - ${this.deps.topicTitle(w.topicId)}：選了「${w.given}」${right ? `（正確：${right}）` : ""}${tag}`);
          }
        }
        return lines.join("\n");
      })
      .join("\n\n");
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

// 「12/03 21:10」 in local time.
function localStamp(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
