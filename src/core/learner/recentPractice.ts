import type { LearnEvent } from "../model/learner";

// 最近練習 (規劃書 17 §1.6): the grammar answers in learner.json, split into
// practice sessions — a gap of more than SESSION_GAP_MS starts a new one —
// newest first. Skips and 👎 aren't answers. Pure, no AI.

export const SESSION_GAP_MS = 30 * 60_000;
export const RECENT_SESSIONS = 3;

export interface SessionTopic {
  topicId: string;
  answered: number;
  correct: number;
}

export interface WrongAnswer {
  topicId: string;
  questionId?: string;
  given?: string;
  errorTag?: string;
}

export interface PracticeSession {
  start: string; // ISO, first answer
  end: string; // ISO, last answer
  // In order of first appearance.
  topics: SessionTopic[];
  answered: number;
  correct: number;
  wrong: WrongAnswer[];
}

const ANSWER = new Set(["correct", "wrong", "hinted"]);

// grammar-objective focus id = `${topicId}/${objectiveId}`.
export function topicOfEvent(e: Pick<LearnEvent, "focus">): string {
  return e.focus.id.split("/")[0];
}

function isGrammarAnswer(e: LearnEvent): boolean {
  return e.track === "grammar" && e.focus.kind === "grammar-objective" && ANSWER.has(e.result);
}

// Events in any order; sessions newest first, at most `limit`.
export function recentSessions(events: readonly LearnEvent[], limit = RECENT_SESSIONS): PracticeSession[] {
  const answers = events.filter(isGrammarAnswer).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const groups: LearnEvent[][] = [];
  let lastMs = -Infinity;
  for (const e of answers) {
    const t = Date.parse(e.at);
    if (t - lastMs > SESSION_GAP_MS || !groups.length) groups.push([]);
    groups[groups.length - 1].push(e);
    lastMs = t;
  }
  return groups.reverse().slice(0, limit).map(toSession);
}

function toSession(list: LearnEvent[]): PracticeSession {
  const byTopic = new Map<string, SessionTopic>();
  const wrong: WrongAnswer[] = [];
  let correct = 0;
  for (const e of list) {
    const topicId = topicOfEvent(e);
    let row = byTopic.get(topicId);
    if (!row) byTopic.set(topicId, (row = { topicId, answered: 0, correct: 0 }));
    row.answered++;
    if (e.result === "wrong") {
      const w: WrongAnswer = { topicId };
      if (e.questionId) w.questionId = e.questionId;
      if (e.given) w.given = e.given;
      if (e.errorTag) w.errorTag = e.errorTag;
      wrong.push(w);
    } else {
      row.correct++;
      correct++;
    }
  }
  return { start: list[0].at, end: list[list.length - 1].at, topics: [...byTopic.values()], answered: list.length, correct, wrong };
}

// The newest grammar answer's time, or undefined.
export function lastGrammarAnswerAt(events: readonly LearnEvent[]): string | undefined {
  let best: string | undefined;
  for (const e of events) if (isGrammarAnswer(e) && (!best || Date.parse(e.at) > Date.parse(best))) best = e.at;
  return best;
}

export function sessionTotals(sessions: readonly PracticeSession[]): { answered: number; correct: number } {
  return sessions.reduce((a, s) => ({ answered: a.answered + s.answered, correct: a.correct + s.correct }), { answered: 0, correct: 0 });
}
