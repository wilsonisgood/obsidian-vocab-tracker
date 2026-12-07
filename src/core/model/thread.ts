import type { Record_ } from "./entry";
import type { FocusRef } from "./learner";

// AI discussion threads (規劃書 06 §4.1). Persisted in store/threads.json,
// owned by services/threads/ThreadService.

// Mirrors services/ai/errors.ts AiErrorCode. Duplicated as a plain string
// union because core/** can't import services; the service only ever
// writes codes from that list.
export type TurnErrorCode = string;

export type Anchor =
  | { kind: "paragraph"; path: string; blockId?: string; hash: string; snapshot: string }
  // origin: the note the word was captured from, for 「出自 ¶12」 and the
  // prompt's source paragraph.
  | { kind: "word"; entryId: string; origin?: { path: string; blockId?: string } }
  | { kind: "trivia-session" }
  // Wave 9 DS/DU (A9) — one DNA discussion thread per morpheme, threadId
  // morphemeThreadId(morphemeId) (core/model/morpheme.ts).
  | { kind: "morpheme"; morphemeId: string }
  // 學習夥伴 (規劃書 15 §7): free conversations about how to learn; several
  // can exist, each its own thread.
  | { kind: "buddy" }
  // 1030 #4 「複習這篇筆記」: one whole-article discussion per note (its main
  // idea, structure, free questions). Follows the note when it's renamed.
  | { kind: "note"; path: string };

export type TurnStatus = "done" | "streaming" | "error" | "aborted";

export interface TurnUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ShareSource {
  kind: "word" | "paragraph";
  word?: string;
  meaning?: string;
  title?: string;
  // The paragraph (≤ 400 chars).
  text?: string;
}

// 規劃書 18 §4.3: the practice question a buddy turn is about.
export interface QuestionRef {
  source: "player" | "flashcard";
  // PlayerKind or "flashcard".
  kind: string;
  // The stem (player) or the word (flashcard).
  text: string;
  options?: string[];
  answered: boolean;
  // The right option text — only filled once answered.
  answer?: string;
  given?: string;
  correct?: boolean;
  // 「文法 · 現在完成式」.
  tag?: string;
  focus?: FocusRef;
  track?: string;
}

// 規劃書 18 §6.2 ①: what was known when the question was asked.
export interface TurnContext {
  via: "orb" | "page";
  // Where the learner was: an OrbPage key (18b: note path or `view:<type>`;
  // P2/P3 turns stored an EntryFileId here).
  page?: string;
  // 18b U2: that page described for the prompt (「文法主題頁：現在完成式」).
  place?: string;
  question?: QuestionRef;
  // Active staged goals then.
  goals?: { goalId: string; stageId?: string }[];
}

export type SurpriseKind = "joke" | "quote" | "poem" | "song";

export interface Turn {
  id: string;
  role: "user" | "assistant";
  // User turn: what the bubble shows (the question, or the quick action's
  // label). Assistant turn: the answer — partial text for aborted/error.
  content: string;
  at: string;
  // Bumped on pin/feedback edits so a merge keeps the newer copy.
  updatedAt?: string;
  // Turns are never removed in place (a merge would resurrect them from
  // the other device's copy); a retry tombstones the failed pair instead.
  deletedAt?: string;
  taskId?: string;
  taskVersion?: number;
  // User turns: the highlighted text that went with the question, and the
  // exact final message sent to the model. History replays `sent` verbatim
  // so earlier turns stay byte-identical even after a template changes
  // (規劃書 06 §6.4.1).
  selection?: string;
  question?: string;
  sent?: string;
  subjectEntryId?: string;
  // 聊聊最近讀的: what the buddy picked — the word, or 〈note title〉 for a paragraph.
  shareSubject?: string;
  // 聊聊最近讀的: the picked material itself, for the quote card above the
  // buddy's question.
  shareSource?: ShareSource;
  status: TurnStatus;
  error?: TurnErrorCode;
  errorMessage?: string;
  // "max_tokens" when the answer was cut off by the length cap.
  stop?: "end" | "max_tokens" | "refusal";
  model?: string;
  provider?: string;
  usage?: TurnUsage;
  feedback?: "up" | "down";
  // Buddy answers: the 〔接著聊〕 topics parsed from the answer's last line.
  suggestions?: string[];
  // User turns (規劃書 18 §6.2 ①): what was known when this was asked.
  ctx?: TurnContext;
  // Assistant: the 〔帶你去〕 target ids, and the 〔表情〕 emoji.
  goTo?: string[];
  emoji?: string;
  // Assistant: this answer carried a surprise, and what the learner said of it.
  surprise?: SurpriseKind;
  surpriseVerdict?: "like" | "less";
  pinnedToGrammar?: boolean;
}

export interface Thread extends Record_ {
  id: string;
  anchor: Anchor;
  turns: Turn[];
  // Buddy conversations: how many question-answer groups (counted from the
  // first, deleted ones included) were already tidied into discussion notes.
  archivedCount?: number;
}

// One thread per word, with a deterministic id so two devices that each
// start discussing the same word end up with one thread after sync.
export function wordThreadId(entryId: string): string {
  return `word:${entryId}`;
}

export function liveTurns(thread: Thread | undefined): Turn[] {
  return thread ? thread.turns.filter((t) => !t.deletedAt) : [];
}

// 一組問答 (1006 #20): a user turn and the assistant turn right after it
// (its answer). `assistant` is absent for a question with no answer yet
// — the normal in-flight case, or an orphan that shouldn't happen but
// the pairing doesn't assume otherwise.
export interface TurnPair {
  user: Turn;
  assistant?: Turn;
}

// Pairs every user turn in `turns` with the assistant turn that follows
// it, in array order. Pass `thread.turns` (not liveTurns) when a caller
// needs to find a pair that's already tombstoned — ThreadService's
// restoreTurnPair relies on that to undo a delete.
export function pairTurns(turns: readonly Turn[]): TurnPair[] {
  const pairs: TurnPair[] = [];
  let pending: Turn | null = null;
  for (const turn of turns) {
    if (turn.role === "user") {
      if (pending) pairs.push({ user: pending });
      pending = turn;
    } else if (pending) {
      pairs.push({ user: pending, assistant: turn });
      pending = null;
    }
    // An assistant turn with no pending question before it shouldn't
    // happen (ask() always pushes both together) — skipped rather than
    // guessed at.
  }
  if (pending) pairs.push({ user: pending });
  return pairs;
}

// Finds the pair `turnId` belongs to, whichever half (question or
// answer) it names.
export function findTurnPair(turns: readonly Turn[], turnId: string): TurnPair | undefined {
  return pairTurns(turns).find((p) => p.user.id === turnId || p.assistant?.id === turnId);
}
