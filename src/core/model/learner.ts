import type { CefrTier } from "../wordlists/cefr";
import type { PracticeQuestion } from "./practice";
import type { GoalRecord } from "../goals/model";
import type { PlacementResult } from "../learner/placement";
import type { TopicLogEntry } from "../learner/topicLog";
import type { SurpriseKind } from "./thread";
// Learner layer (規劃書 12 §1): one LearnEvent per answered question; mastery
// and weaknesses are computed from events, never stored. Pool and mistake
// records live beside them in store/learner.json.

// para: 換句話說 — paraphrase questions on paragraphs the learner discussed.
export type Track = "grammar" | "poly" | "vocab" | "mix" | "para";
export type FocusKind = "grammar-objective" | "sense" | "word" | "paragraph";
// grammar-objective id = `${topicId}/${objectiveId}`; sense = "get.arrive"; word = VocabEntry.id;
// paragraph = the paragraph discussion's thread id
export interface FocusRef {
  kind: FocusKind;
  id: string;
}
export type LearnResult = "correct" | "wrong" | "skipped" | "hinted" | "retired";

export interface LearnEvent {
  id: string;
  at: string;
  track: Track;
  focus: FocusRef;
  result: LearnResult;
  // What was picked when wrong (option text or senseId).
  given?: string;
  errorTag?: string;
  questionId?: string;
  // 作答時間 (規劃書 17 §2.13): ms from the question appearing to the
  // answer; left out when it doesn't count (left the app, too long…).
  ms?: number;
  // The player's question kind (choice, find-error, paraphrase…).
  qtype?: string;
}

export type PoolRemoveReason = "answered" | "skipped" | "retired" | "filtered";

export interface PoolItem {
  id: string; // = `${track}:${questionId}`
  track: Track;
  questionId: string;
  // Questions from the same scenario share it.
  scenarioId?: string;
  // Answer order within the pool (ascending).
  seq: number;
  // 1030 #4: a pool of its own (「複習這篇筆記」: `note:<path>`), so it and the
  // practice hub's tab never empty each other. Absent = the hub's pool.
  lane?: string;
  addedAt: string;
  updatedAt: string;
  removedAt?: string;
  removeReason?: PoolRemoveReason;
}

export interface MistakeItem {
  id: string; // = `${track}:${questionId}`
  track: Track;
  questionId: string;
  focus: FocusRef;
  addedAt: string;
  lastWrongAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

// `value` is shaped by each tab.
export interface TrackFilter {
  id: Track;
  value: unknown;
  updatedAt: string;
}

export interface LearnerMeta {
  grammarMigratedAt?: string;
  // 規劃書 15 §2.1: threads.json was backfilled into asks[] once.
  asksMigratedAt?: string;
}

// A word's CEFR level as tagged by the AI; never pruned (asked once, kept).
export interface WordCefr {
  id: string; // lowercased word
  level: CefrTier;
  at: string; // ISO
}

// 1030 #3 語境意思: what the words of one paragraph mean there, glossed by
// the AI once after the learner discussed the paragraph (or a word in it).
// Keyed by the paragraph's text hash (core/text/hash.ts paragraphHash), so
// renaming the note keeps it and editing the paragraph makes a new one.
export interface GlossWord {
  w: string; // lowercased, as it appears in the paragraph
  pos?: string;
  zh: string; // 在這段裡的中文意思
  en: string; // short English explanation for this context
}
export interface ParagraphGloss {
  id: string; // paragraphHash(text)
  path: string; // the note it was glossed in (informational)
  words: GlossWord[]; // empty: glossed, nothing worth glossing
  at: string; // ISO
}

// 「生字集短文」 (規劃書 19): one per note, id = the note's path.
export interface NotePassage {
  id: string; // = note path
  path: string;
  text?: string; // the AI passage with **bold** liked words; absent until written
  words?: string[]; // entry ids it was written with
  checked: string[]; // ticked entry ids: the 單字 tab's scope
  at: string; // ISO, last change (newer wins when merging)
}

export interface LearnerShard {
  events: LearnEvent[];
  pool: PoolItem[];
  mistakes: MistakeItem[];
  filters: TrackFilter[];
  // Scenario questions of 常用字 / 單字情境 / 混合 (第十七波 S).
  questions: PracticeQuestion[];
  meta: LearnerMeta;
  // 第十九波 D1; absent in older files.
  reading?: ReadingVisit[];
  diaryPicks?: DiaryPick[];
  // 規劃書 15 R1; absent in older files.
  asks?: AskEvent[];
  wordTouches?: WordTouch[];
  // 第二十三波 R7: levels the AI gave to words outside the CEFR-J list.
  wordCefr?: WordCefr[];
  // 1030 #3; absent in older files.
  glosses?: ParagraphGloss[];
  // 規劃書 19 step 5; absent until the first passage is written or ticked.
  notePassages?: NotePassage[];
  // 規劃書 17 §1.6; absent until the first one is written.
  grammarNote?: GrammarNote;
  // 規劃書 17 M2 我的目標; absent until the first goal.
  goals?: GoalRecord[];
  // 規劃書 18 起點檢測; absent until taken.
  placement?: PlacementResult;
  // 規劃書 18 P2; absent until the first 喜歡／少一點 vote.
  buddyPrefs?: BuddyPrefs;
  // 規劃書 18 P2 §6.2 ②; absent until the first tidy-up with knowledge points.
  topicLog?: TopicLogEntry[];
  topicCards?: TopicCard[]; // 規劃書 18 §6.2 ③
  buddyMemory?: BuddyMemory; // §5.3
  care?: CareState; // §5.2
}

// 知識點卡 (規劃書 18 §6.2 ③): the learner's edits and the AI's reading of one
// knowledge point; entries and "appears in" are computed (core/buddy/cards.ts).
export interface TopicCard {
  key: string; // FocusRef `${kind}:${id}`, or "free:<slug>"
  title?: string; // the learner's own name
  hidden?: boolean;
  mergedInto?: string; // key of the card this one was merged into
  understanding?: string; // AI「你現在的理解」, <= 120 chars
  basedOn?: number; // how many topicLog entries it had seen when written
  at?: string;
  updatedAt: string;
}

// 長期記憶 (§5.3): up to MAX_MEMORY_PER_KIND notes per kind, newest kept.
export type BuddyMemoryKind = "motivation" | "likes" | "surprise" | "stress";
export const BUDDY_MEMORY_KINDS: readonly BuddyMemoryKind[] = ["motivation", "likes", "surprise", "stress"];
export const MAX_MEMORY_PER_KIND = 5;
export interface BuddyMemory {
  notes: { kind: BuddyMemoryKind; text: string; at: string }[];
  updatedAt: string;
}

// 照顧心態 (§5.2): the learner agreed to a lighter load / a holiday.
export interface CareState {
  reduceUntil?: string;
  reduceFactor?: number;
  holidayUntil?: string;
  lastAskedAt?: string;
  updatedAt: string;
}

export interface SurpriseVote {
  kind: SurpriseKind;
  verdict: "like" | "less";
  at: string;
}

export interface BuddyPrefs {
  surpriseAt?: string;
  votes: SurpriseVote[];
}

// Buddy's note on the latest grammar practice (grammar.recentNote). One
// per learner; across devices the newer `at` wins.
export interface GrammarNote {
  text: string;
  basedOn: string; // ISO time of the newest answer it looked at
  at: string; // ISO, when it was written
  day: string; // local YYYY-MM-DD of `at`
  count: number; // notes written that day (cap: 3)
}

export const TRACKS: readonly Track[] = ["grammar", "poly", "vocab", "mix", "para"];
export const FOCUS_KINDS: readonly FocusKind[] = ["grammar-objective", "sense", "word", "paragraph"];
export const LEARN_RESULTS: readonly LearnResult[] = ["correct", "wrong", "skipped", "hinted", "retired"];

// Reading log (第十九波 D1, 1016 #6-#8): which articles the learner
// interacted with, per local day. Titles only, never body text.
export type ReadingKind = "word" | "paragraph" | "add";
export const READING_KINDS: readonly ReadingKind[] = ["word", "paragraph", "add"];
export interface ReadingVisit {
  id: string; // `${day}|${path}|${heading ?? ""}`
  day: string; // local date YYYY-MM-DD
  at: string; // first interaction (ISO)
  updatedAt: string; // last interaction (ISO)
  path: string;
  title: string; // H1, else the file name
  heading?: string; // nearest H2/H3 above the interaction
  kinds: ReadingKind[];
}

// Quotes / places the diary already used, so they aren't picked again.
export type DiaryPickKind = "quote" | "place";
export const DIARY_PICK_KINDS: readonly DiaryPickKind[] = ["quote", "place"];
export interface DiaryPick {
  id: string; // `${kind}|${key}`
  kind: DiaryPickKind;
  key: string; // normalized (see normalizePickKey)
  day: string; // the diary day it was used on
  at: string;
}

// AI help requests (規劃書 15 §2.1): one per question asked in a discussion
// thread, kept here so deleting a discussion doesn't erase the history.
export type AskSurface = "word" | "paragraph" | "trivia" | "morpheme" | "grammar" | "buddy" | "other";
export const ASK_SURFACES: readonly AskSurface[] = ["word", "paragraph", "trivia", "morpheme", "grammar", "buddy", "other"];
export const ASK_TEXT_MAX = 80;
export interface AskEvent {
  id: string; // = the user turn's id
  at: string;
  surface: AskSurface;
  taskId: string; // "paragraph.translate", "word.compare"…
  entryId?: string; // the word discussed / the trivia subject
  path?: string; // the paragraph discussion's note
  selection?: string; // highlighted text, first ASK_TEXT_MAX chars
  custom: boolean; // the learner typed their own question
  question?: string; // first ASK_TEXT_MAX chars
  ok: boolean; // an answer came back
}

// Reading-view lookups and 🔊 presses (規劃書 15 §2.2), one row per local
// day + word. Card autoplay doesn't count as a press.
export interface WordTouch {
  id: string; // `${day}|${word}`
  day: string; // local date YYYY-MM-DD
  word: string; // lowercased
  lookup: number;
  pronounce: number;
  saved: boolean; // already in the vocab list the first time it was touched
  updatedAt: string;
}
