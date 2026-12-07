import { t } from "../../core/i18n";
import type { VocabEntry } from "../../core/model/entry";
import { findTurnPair, liveTurns, wordThreadId, type Anchor, type ShareSource, type SurpriseKind, type Thread, type Turn, type TurnContext } from "../../core/model/thread";
import type { NoteReaderPort, StoragePort } from "../../core/ports";
import { mergeThreads, settleStaleTurns, threadsFingerprint } from "../../core/store/threads";
import { TypedEmitter } from "../../core/events";
import type { VocabStore } from "../../core/store/VocabStore";
import type { AiService } from "../ai/AiService";
import { isAiError } from "../ai/errors";
import type { ChatMessage } from "../ai/providers/types";
import type { AnchorResolution, ParagraphAnchor, ParagraphAnchorService, SectionRef } from "../anchors/ParagraphAnchorService";
import { paragraphKey, questionCount } from "../anchors/ParagraphIndex";
import { paragraphInput } from "../anchors/paragraphInput";
import { trailingBlockId } from "../../core/text/blockId";
import { paragraphHash, sha1 } from "../../core/text/hash";
import { plainParagraph, splitParagraphSpans } from "../../core/text/paragraphs";
import { noteTitle } from "../anchors/paragraphInput";
import { noteLearnerContext } from "../../core/learner/noteLearnerContext";
import type { NoteInput } from "../ai/tasks/note";
import { buildAskEvent } from "../../core/learner/asks";
import type { AskEvent } from "../../core/model/learner";
import {
  appendBatch, archivePath, batchMarker, buildEntries, digestConversation, fallbackWords, renderBatchSection, renderDayNote,
  type WordLink,
} from "../../core/learner/buddyArchive";
import { digestIsEmpty, parseDigest, type Digest, type DigestMemory } from "../../core/learner/buddyDigest";
import { answeredPairs, ARCHIVE_TAKE, ARCHIVE_TRIGGER, localDay, MANUAL_TIDY_MIN, TIDY_KEEP } from "../../core/learner/buddyGroups";
import { parseSuggestions } from "../../core/learner/buddySuggestions";
import { parseEmoji, parseGoTo } from "../../core/learner/buddyMarkers";
import { navPromptList, type NavTarget } from "../../core/buddy/navTargets";
import { formatQuestion } from "../../core/buddy/questionBlock";
import type { TopicLogEntry } from "../../core/learner/topicLog";
import type { FocusRef } from "../../core/model/learner";
import { pickShare, pickShareStyle, rememberShare, shareBrief, shareSource, shareSourceOf, shareSubject, type ShareItem } from "../../core/learner/sharePick";
import { addPin, pinText, removePin } from "./pin";
import { findWordSource, wordInput } from "./wordInput";

// AI discussion threads (規劃書 06 §4.4, M4). Owns store/threads.json the
// way SrsService owns reviews.json: lazily loaded, debounced writes, and a
// read-merge-write on every save so another device's synced turns are
// never overwritten.
//
// Streaming text is kept in memory and announced through
// "thread:turn-delta" only; the thread itself is saved when the answer
// finishes (or stops / fails), never once per token.

export const THREADS_SHARD = "threads";
const WRITE_DEBOUNCE_MS = 500;

interface ThreadsShard {
  threads: Thread[];
}

export interface ThreadEvents {
  "thread:upsert": Thread;
  // `text` is the whole answer so far, not just the new piece.
  "thread:turn-delta": { threadId: string; turnId: string; text: string };
  "thread:retry-wait": { threadId: string; turnId: string; delayMs: number };
  // Threads were replaced by a merge with the disk copy (sync).
  "threads:reloaded": void;
}

export type ThreadAi = Pick<AiService, "prepare" | "complete" | "cancel" | "tasks">;

export interface ThreadServiceDeps {
  storage: StoragePort;
  store: VocabStore;
  ai: ThreadAi;
  notes: NoteReaderPort;
  // Paragraph discussions (M5). Optional so word-only setups and tests
  // don't need a vault; the paragraph methods throw without it.
  anchors?: Pick<ParagraphAnchorService, "create" | "resolve">;
  clock?: () => Date;
  newId?: () => string;
  // 規劃書 15 §2.1: told once per finished round (done, error or stopped).
  onAsked?: (e: AskEvent) => void;
  // 1030 #3: a discussion round finished (ok: an answer came back) — the
  // paragraph's 語境意思 is glossed from here.
  onDiscussed?: (anchor: Anchor, ok: boolean) => void;
  // 學習夥伴: the learner's background text (buddyContext()), read fresh on
  // every question. Without it the buddy gets an empty context.
  buddyContext?: (taskId: string) => Promise<string>;
  // 聊聊最近讀的: what the learner read lately (collectShareItems()).
  shareMaterial?: () => Promise<ShareItem[]>;
  random?: () => number;
  // 對話十則存檔: where the notes go. Without it nothing is saved.
  buddyArchive?: {
    folder: () => string;
    exists: (path: string) => boolean;
    create: (path: string, content: string) => Promise<void>;
    // Atomic edit of an existing note (VaultPort.process).
    process: (path: string, fn: (text: string) => string) => Promise<unknown>;
    // The day note, wherever the learner moved it (`vocab-tracker-id`).
    findNote?: (id: string) => string | null;
    onSaved?: (path: string) => void;
    // 這次的收穫 needs the AI; false skips it.
    digestReady?: () => boolean;
    // Word page path (for [[link|word]]); null when the word has none.
    wordLink?: WordLink;
    // Is the word in the learner's list.
    isSavedWord?: (word: string) => boolean;
  };
  // 規劃書 18 P2: where 〔帶你去〕 may send the learner (read per question).
  navTargets?: () => readonly NavTarget[];
  // The learner's words this round, so it can tell whether they sound tired;
  // a value means this answer gets a surprise of that kind. Pure: the "shown"
  // bookkeeping is onSurpriseShown.
  surpriseHint?: (text: string) => { kind: SurpriseKind; hint: string } | null;
  // A done answer carried a surprise (record surpriseAt).
  onSurpriseShown?: (kind: SurpriseKind) => void;
  // The goals in progress, written onto the question's context.
  activeGoals?: () => { goalId: string; stageId?: string }[];
  // 喜歡／少一點 on a surprise.
  onSurpriseVote?: (kind: SurpriseKind, verdict: "like" | "less") => void;
  // 整理時碰到的知識點 (§6.2 ②).
  saveTopicLog?: (e: TopicLogEntry) => void;
  // The knowledge points the digest may pick from, as `id — label` lines.
  digestRefs?: () => string;
  // A picked id → its FocusRef; null when it is not a real one.
  validRef?: (id: string) => FocusRef | null;
  // 長期記憶 (規劃書 18 §5.3): what the digest found of the learner's
  // motivation, likes, surprise taste and stress. Merge with appendMemory().
  saveMemory?: (notes: DigestMemory[]) => void;
}

export interface AskParams {
  threadId: string;
  anchor: Anchor;
  taskId: string;
  input: unknown;
  // What the user bubble shows: the question, or the quick action's label.
  display: string;
  question?: string;
  selection?: string;
  // 冷知識: the word this round is about (規劃書 06 §7.4), kept on both turns.
  subjectEntryId?: string;
  shareSubject?: string;
  shareSource?: ShareSource;
  // 規劃書 18 P2: buddy only.
  ctx?: TurnContext;
  surprise?: SurpriseKind;
}

export interface WordAsk {
  taskId: string;
  question?: string;
  selection?: string;
}

export interface ParagraphAsk {
  taskId: string;
  question?: string;
  selection?: string;
}

// An existing paragraph thread, or a reading-mode section to start (or
// find) one for.
export type ParagraphTarget = { threadId: string } | SectionRef;

const PARAGRAPH_THREAD_PREFIX = "paragraph:";
const BUDDY_THREAD_PREFIX = "buddy:";

export interface BuddyAsk {
  taskId: string;
  question?: string;
  selection?: string;
  ctx?: TurnContext;
}

function defaultId(now: Date): string {
  return `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Earlier rounds for the prompt: each question paired with an answer that
// has text. Failed rounds are left out entirely, so the model never sees a
// question without its answer.
export function historyOf(thread: Thread | undefined): ChatMessage[] {
  const out: ChatMessage[] = [];
  let pending: Turn | null = null;
  for (const turn of liveTurns(thread)) {
    if (turn.role === "user") {
      pending = turn;
      continue;
    }
    if (pending && turn.content.trim() && (turn.status === "done" || turn.status === "aborted")) {
      out.push({ role: "user", content: pending.sent ?? pending.content });
      out.push({ role: "assistant", content: turn.content });
    }
    pending = null;
  }
  return out;
}

export class ThreadService {
  readonly events = new TypedEmitter<ThreadEvents>();
  private threads: Thread[] = [];
  private loading: Promise<void> | null = null;
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWrite: Promise<void> = Promise.resolve();
  // threadId → the assistant turn currently streaming.
  private active = new Map<string, Turn>();
  private partial = new Map<string, string>();
  // Sections whose anchor is being created (path + line), so a double
  // click can't write two block ids into the same paragraph.
  private creating = new Set<string>();
  // Threads being tidied right now (auto and manual share it).
  private tidying = new Set<string>();
  private disposed = false;
  private clock: () => Date;
  private newId: () => string;
  // Keys of the latest 聊聊最近讀的 picks, newest last.
  private recentShares: string[] = [];
  private lastShareKind: ShareItem["kind"] | undefined;
  private lastShareStyle: string | undefined;

  constructor(private deps: ThreadServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.newId ?? (() => defaultId(this.clock()));
  }

  // store/threads.json is read the first time a discussion is opened
  // (規劃書 06 §4.2). Memoized, so callers can await it freely.
  ensureLoaded(): Promise<void> {
    if (!this.loading) {
      this.loading = this.readDisk().then((disk) => {
        // Only the first load settles stale "streaming" turns: later
        // reloads may see this session's own in-flight turn on disk.
        this.threads = mergeThreads(this.threads, settleStaleTurns(disk));
      });
    }
    return this.loading;
  }

  // Unions a synced copy from disk into memory. A no-op until something
  // has opened a discussion — the first load reads the latest file anyway.
  async reload(): Promise<void> {
    if (!this.loading) return;
    await this.loading;
    const disk = await this.readDisk();
    this.threads = mergeThreads(this.threads, disk);
    this.events.emit("threads:reloaded", undefined);
    // §4.3: when this device has turns the synced copy lacks, write the
    // union back, so the other device gets them and a restart doesn't
    // lose them. Order-insensitive, so devices that agree never ping-pong.
    if (!this.disposed && threadsFingerprint(this.threads) !== threadsFingerprint(disk)) this.scheduleWrite();
  }

  private async readDisk(): Promise<Thread[]> {
    try {
      const shard = await this.deps.storage.readShard<ThreadsShard>(THREADS_SHARD);
      return Array.isArray(shard?.threads) ? shard.threads : [];
    } catch (e) {
      console.error("Vocab Tracker: couldn't read threads", e);
      return [];
    }
  }

  get(threadId: string): Thread | undefined {
    return this.threads.find((th) => th.id === threadId && !th.deletedAt);
  }

  wordThread(entryId: string): Thread | undefined {
    return this.get(wordThreadId(entryId));
  }

  // Number of questions asked in a word's thread (the 「AI n」 tab badge).
  wordQuestionCount(entryId: string): number {
    return liveTurns(this.wordThread(entryId)).filter((turn) => turn.role === "user").length;
  }

  isBusy(threadId: string): boolean {
    return this.active.has(threadId);
  }

  // The answer streamed so far for a turn that's still streaming.
  streamingText(turnId: string): string | undefined {
    return this.partial.get(turnId);
  }

  stop(threadId: string): void {
    this.deps.ai.cancel(threadId);
  }

  async ask(p: AskParams): Promise<void> {
    await this.ensureLoaded();
    if (this.disposed || this.active.has(p.threadId)) return;

    let thread = this.get(p.threadId);
    const { task, request } = this.deps.ai.prepare(p.taskId, p.input, historyOf(thread));
    if (!thread) {
      thread = { id: p.threadId, anchor: p.anchor, turns: [], createdAt: this.nowIso(), rev: 0 };
      this.threads.push(thread);
    }

    const at = this.nowIso();
    const user: Turn = {
      id: this.newId(),
      role: "user",
      content: p.display,
      at,
      taskId: task.id,
      status: "done",
      sent: request.messages[request.messages.length - 1]?.content,
    };
    if (p.question) user.question = p.question;
    if (p.selection) user.selection = p.selection;
    if (p.subjectEntryId) user.subjectEntryId = p.subjectEntryId;
    if (p.shareSubject) user.shareSubject = p.shareSubject;
    if (p.shareSource) user.shareSource = p.shareSource;
    if (p.ctx) user.ctx = p.ctx;
    const answer: Turn = {
      id: this.newId(),
      role: "assistant",
      content: "",
      at,
      taskId: task.id,
      taskVersion: task.version,
      status: "streaming",
    };
    if (p.subjectEntryId) answer.subjectEntryId = p.subjectEntryId;
    thread.turns.push(user, answer);
    this.active.set(thread.id, answer);
    this.partial.set(answer.id, "");
    this.changed(thread);

    const threadId = thread.id;
    try {
      const r = await this.deps.ai.complete(request, {
        threadId,
        onDelta: (d) => {
          const text = (this.partial.get(answer.id) ?? "") + d;
          this.partial.set(answer.id, text);
          this.events.emit("thread:turn-delta", { threadId, turnId: answer.id, text });
        },
        onRetry: (_attempt, delayMs) => this.events.emit("thread:retry-wait", { threadId, turnId: answer.id, delayMs }),
      });
      if (this.disposed) return;
      answer.content = r.text;
      answer.status = "done";
      answer.model = r.model;
      answer.provider = r.provider;
      answer.usage = { input: r.usage.input, output: r.usage.output, cacheRead: r.usage.cacheRead, cacheWrite: r.usage.cacheWrite };
      answer.stop = r.stop;
      if (p.anchor.kind === "buddy") {
        const suggestions = parseSuggestions(r.text);
        if (suggestions.length) answer.suggestions = suggestions;
        const goTo = parseGoTo(r.text);
        if (goTo.length) answer.goTo = goTo;
        const emoji = parseEmoji(r.text);
        if (emoji) answer.emoji = emoji;
        if (p.surprise) {
          answer.surprise = p.surprise;
          this.deps.onSurpriseShown?.(p.surprise);
        }
      }
    } catch (e) {
      if (this.disposed) return;
      const streamed = this.partial.get(answer.id) ?? "";
      answer.content = (isAiError(e) ? e.extra.partialText : undefined) ?? streamed;
      if (isAiError(e) && e.code === "aborted") {
        answer.status = "aborted";
      } else {
        answer.status = "error";
        answer.error = isAiError(e) ? e.code : "network";
        const message = e instanceof Error ? e.message : String(e);
        if (message && message !== answer.error) answer.errorMessage = message;
      }
    } finally {
      if (!this.disposed) {
        this.active.delete(threadId);
        this.partial.delete(answer.id);
        this.changed(thread);
        this.reportAsked(user, answer, thread.anchor);
        this.deps.onDiscussed?.(thread.anchor, answer.status === "done");
      }
    }
  }

  private reportAsked(user: Turn, answer: Turn, anchor: Anchor): void {
    if (!this.deps.onAsked) return;
    try {
      this.deps.onAsked(buildAskEvent(user, answer, anchor, user.taskId ? this.deps.ai.tasks.get(user.taskId)?.surface : undefined));
    } catch (e) {
      console.error("Vocab Tracker: onAsked failed", e);
    }
  }

  // Every thread, tombstoned ones included (the asks backfill counts them).
  allThreads(): readonly Thread[] {
    return this.threads;
  }

  // What the user bubble shows: the question, else the quick action's label.
  private displayFor(req: { taskId: string; question?: string }): string {
    const label = this.deps.ai.tasks.get(req.taskId)?.label;
    return req.question?.trim() || (label ? t(label) : req.taskId);
  }

  async askWord(entry: VocabEntry, req: WordAsk): Promise<void> {
    const source = await findWordSource(entry, this.deps.notes);
    const display = this.displayFor(req);
    const anchor: Anchor = { kind: "word", entryId: entry.id };
    if (entry.source?.path) anchor.origin = { path: entry.source.path };
    await this.ask({
      threadId: wordThreadId(entry.id),
      anchor,
      taskId: req.taskId,
      input: wordInput(entry, source, { question: req.question, selection: req.selection }),
      display,
      question: req.question,
      selection: req.selection,
    });
  }

  // 重試: the failed answer and its question are tombstoned (not removed —
  // see Turn.deletedAt) and the same question is asked again.
  async retryWord(entry: VocabEntry, turnId: string): Promise<void> {
    const question = this.dropFailedRound(this.wordThread(entry.id), turnId);
    if (!question?.taskId) return;
    await this.askWord(entry, { taskId: question.taskId, question: question.question, selection: question.selection, ...(question.ctx ? { ctx: question.ctx } : {}) });
  }

  // Tombstones an answer and the question before it; returns the question.
  // Public for TriviaService.retry, which re-asks the round its own way.
  dropFailedRound(thread: Thread | undefined, turnId: string): Turn | null {
    if (!thread || this.isBusy(thread.id)) return null;
    const turns = liveTurns(thread);
    const i = turns.findIndex((turn) => turn.id === turnId);
    if (i < 1) return null;
    const question = turns[i - 1];
    if (question.role !== "user" || !question.taskId) return null;
    const now = this.nowIso();
    for (const turn of [question, turns[i]]) {
      turn.deletedAt = now;
      turn.updatedAt = now;
    }
    this.changed(thread);
    return question;
  }

  // ─── 學習夥伴 (規劃書 15 §7) ─────────────────────────────────────────────

  // Live buddy conversations, most recently updated first.
  buddyThreads(): Thread[] {
    return this.threads
      .filter((th) => !th.deletedAt && th.anchor.kind === "buddy")
      .sort((a, b) => (b.updatedAt ?? b.createdAt ?? "").localeCompare(a.updatedAt ?? a.createdAt ?? ""));
  }

  // An id for a conversation that doesn't exist yet; the thread is created
  // by its first askBuddy().
  newBuddyThreadId(): string {
    return BUDDY_THREAD_PREFIX + this.newId();
  }

  // Asks the buddy. `null` starts a new conversation; an id continues that
  // one (or starts it, when nothing is stored under it yet). Resolves to the
  // thread id, or null when the id belongs to another kind of thread.
  async askBuddy(threadId: string | null, req: BuddyAsk): Promise<string | null> {
    await this.ensureLoaded();
    const id = threadId ?? this.newBuddyThreadId();
    const existing = this.threads.find((th) => th.id === id && !th.deletedAt);
    if (existing && existing.anchor.kind !== "buddy") return null;
    let context = "";
    try {
      context = (await this.deps.buddyContext?.(req.taskId)) ?? "";
    } catch (e) {
      console.error("Vocab Tracker: buddy context failed", e);
    }
    const share = req.taskId === "buddy.share" ? await this.pickShareBrief() : undefined;
    const ctx = this.withGoals(req.ctx);
    const targets = this.deps.navTargets?.() ?? [];
    // No surprise while the learner is working on a practice question.
    const surprise = ctx?.question ? null : this.deps.surpriseHint?.(`${req.question ?? ""}\n${req.selection ?? ""}`.trim()) ?? null;
    await this.ask({
      threadId: id,
      anchor: { kind: "buddy" },
      taskId: req.taskId,
      input: {
        context, question: req.question, selection: req.selection,
        ...(share ? { share: share.brief, shareStyle: share.style, ...share.source } : {}),
        ...(ctx?.question ? { practice: formatQuestion(ctx.question) } : {}),
        ...(ctx?.place ? { place: ctx.place } : {}),
        ...(targets.length ? { nav: navPromptList(targets) } : {}),
        ...(surprise ? { surprise: surprise.hint } : {}),
      },
      display: this.displayFor(req),
      question: req.question,
      selection: req.selection,
      ...(share?.subject ? { shareSubject: share.subject } : {}),
      ...(share?.card ? { shareSource: share.card } : {}),
      ...(ctx ? { ctx } : {}),
      ...(surprise ? { surprise: surprise.kind } : {}),
    });
    void this.archiveBuddy(id).catch((e) => console.error("Vocab Tracker: buddy archive failed", e));
    return id;
  }

  // The context with the goals in progress filled in (when the caller left them out).
  private withGoals(ctx: TurnContext | undefined): TurnContext | undefined {
    if (!ctx) return undefined;
    if (ctx.goals) return ctx;
    const goals = this.deps.activeGoals?.();
    return goals?.length ? { ...ctx, goals } : ctx;
  }

  // 喜歡／少一點 on an answer's surprise.
  setSurpriseVerdict(threadId: string, turnId: string, verdict: "like" | "less"): void {
    const thread = this.get(threadId);
    const turn = thread?.turns.find((x) => x.id === turnId && !x.deletedAt);
    if (!thread || !turn || turn.role !== "assistant" || !turn.surprise) return;
    turn.surpriseVerdict = verdict;
    turn.updatedAt = this.nowIso();
    this.changed(thread);
    this.deps.onSurpriseVote?.(turn.surprise, verdict);
  }

  private async pickShareBrief(): Promise<{ brief: string; style?: string; subject?: string; source?: { sourceTitle: string; sourceParagraph: string }; card?: ShareSource }> {
    let items: ShareItem[] = [];
    try {
      items = (await this.deps.shareMaterial?.()) ?? [];
    } catch (e) {
      console.error("Vocab Tracker: share material failed", e);
    }
    const random = this.deps.random ?? Math.random;
    const item = pickShare(items, this.recentShares, random, this.lastShareKind);
    if (!item) return { brief: "" };
    this.recentShares = rememberShare(this.recentShares, item.key);
    this.lastShareKind = item.kind;
    const style = pickShareStyle(item.kind, this.lastShareStyle, random);
    this.lastShareStyle = style.id;
    return { brief: shareBrief(item), style: style.text, subject: shareSubject(item), source: shareSource(item), card: shareSourceOf(item) };
  }

  // 對話整理: once ten answered groups are alive, the oldest eight are
  // written to a note and tombstoned (the newest two stay to chat on).
  // Nothing is deleted when the note can't be written.
  async archiveBuddy(threadId: string): Promise<void> {
    const cfg = this.deps.buddyArchive;
    const thread = this.get(threadId);
    if (!cfg || !thread || thread.anchor.kind !== "buddy") return;
    const pairs = answeredPairs(thread);
    if (pairs.length < ARCHIVE_TRIGGER) return;
    await this.archiveBatch(thread, pairs, ARCHIVE_TAKE);
  }

  // 現在整理 (18b U4): tidy everything but the newest TIDY_KEEP answered
  // groups. Returns how many groups were tidied (0 = nothing to do); a note
  // that can't be written throws and tombstones nothing.
  async tidyBuddyNow(threadId: string): Promise<number> {
    const thread = this.get(threadId);
    if (!this.deps.buddyArchive || !thread || thread.anchor.kind !== "buddy" || this.isBusy(threadId)) return 0;
    const pairs = answeredPairs(thread);
    if (pairs.length < MANUAL_TIDY_MIN) return 0;
    return this.archiveBatch(thread, pairs, pairs.length - TIDY_KEEP);
  }

  // Writes the oldest `take` groups to the day note, then tombstones them.
  private async archiveBatch(thread: Thread, pairs: ReturnType<typeof answeredPairs>, take: number): Promise<number> {
    const cfg = this.deps.buddyArchive;
    if (!cfg || this.tidying.has(thread.id)) return 0;
    this.tidying.add(thread.id);
    try {
      return await this.archiveBatchLocked(thread, pairs, take, cfg);
    } finally {
      this.tidying.delete(thread.id);
    }
  }

  private async archiveBatchLocked(thread: Thread, pairs: ReturnType<typeof answeredPairs>, take: number, cfg: NonNullable<ThreadServiceDeps["buddyArchive"]>): Promise<number> {
    const threadId = thread.id;
    const batch = pairs.slice(0, take);
    const start = thread.archivedCount ?? 0;
    const now = this.clock();
    const day = localDay(now);
    const labelOf = (id: string) => {
      const label = this.deps.ai.tasks.get(id)?.label;
      return label ? t(label) : undefined;
    };
    const entries = buildEntries(batch, pairs[take]?.user, labelOf);
    const digest = await this.digestOf(entries, cfg);
    const refs = this.knowledgeRefs(batch, digest);
    if (digest?.memory?.length && this.deps.saveMemory) {
      try {
        this.deps.saveMemory(digest.memory);
      } catch (e) {
        console.error("Vocab Tracker: save buddy memory failed", e);
      }
    }
    const words = digest?.words.length ? digest.words : fallbackWords(entries, cfg.isSavedWord ?? (() => false));
    const section = renderBatchSection({ threadId, start, entries, digest, words, now, wordLink: cfg.wordLink });

    const existing = cfg.findNote?.(`buddy-day-${day}`) ?? null;
    const path = existing ?? archivePath(cfg.folder(), day);
    if (cfg.exists(path)) {
      let written = false;
      await cfg.process(path, (text) => {
        const next = appendBatch(text, batchMarker(threadId, start), section, words);
        written = next !== null;
        return next ?? text;
      });
      if (written) cfg.onSaved?.(path);
    } else {
      await cfg.create(path, renderDayNote(day, words, section, now));
      cfg.onSaved?.(path);
    }
    if (this.deps.saveTopicLog && (refs.refs.length || refs.topics.length)) {
      this.deps.saveTopicLog({ at: this.nowIso(), threadId, start, notePath: path, ...refs });
    }
    // Only after the note is safe are the eight groups tombstoned.
    const stamp = this.nowIso();
    for (const p of batch) {
      for (const turn of [p.user, p.assistant]) {
        turn.deletedAt = stamp;
        turn.updatedAt = stamp;
      }
    }
    thread.archivedCount = start + take;
    this.changed(thread);
    return take;
  }

  // The knowledge points the eight groups touched: the questions asked about
  // plus what the digest picked (only ids validRef accepts).
  private knowledgeRefs(batch: ReturnType<typeof answeredPairs>, digest: Digest | null): { refs: FocusRef[]; topics: string[] } {
    const refs: FocusRef[] = [];
    const add = (r: FocusRef) => {
      if (!refs.some((x) => x.kind === r.kind && x.id === r.id)) refs.push(r);
    };
    for (const p of batch) {
      const f = p.user.ctx?.question?.focus;
      if (f) add(f);
    }
    const topics: string[] = [];
    for (const id of digest?.knowledge ?? []) {
      const r = this.deps.validRef?.(id);
      if (!r) continue;
      add(r);
      if (!topics.includes(id)) topics.push(id);
    }
    return { refs, topics };
  }

  // The AI's 這次的收穫; null when it is off or fails (the note then lists words only).
  private async digestOf(entries: Parameters<typeof digestConversation>[0], cfg: NonNullable<ThreadServiceDeps["buddyArchive"]>): Promise<Digest | null> {
    if (!cfg.digestReady?.()) return null;
    let refsText = "";
    try {
      refsText = this.deps.digestRefs?.() ?? "";
    } catch (e) {
      console.error("Vocab Tracker: digest refs failed", e);
    }
    try {
      const { request } = this.deps.ai.prepare("buddy.digest", { conversation: digestConversation(entries), ...(refsText ? { refs: refsText } : {}) }, []);
      const r = await this.deps.ai.complete(request, { threadId: `digest:${this.newId()}` });
      const d = parseDigest(r.text);
      return d && !digestIsEmpty(d) ? d : null;
    } catch (e) {
      console.error("Vocab Tracker: buddy digest failed", e);
      return null;
    }
  }

  async retryBuddy(threadId: string, turnId: string): Promise<void> {
    const question = this.dropFailedRound(this.get(threadId), turnId);
    if (!question?.taskId) return;
    await this.askBuddy(threadId, { taskId: question.taskId, question: question.question, selection: question.selection });
  }

  // ─── Paragraph discussions (規劃書 06 §5.1, M5) ──────────────────────────

  // Live paragraph threads, optionally only those of one note — the
  // sidebar's 「段落討論（n）」 list and the badge index's source.
  paragraphThreads(path?: string): Thread[] {
    return this.threads.filter(
      (th) => !th.deletedAt && th.anchor.kind === "paragraph" && (path === undefined || th.anchor.path === path)
    );
  }

  // The discussion of a reading-mode section (its raw text), matched the
  // same way the badge index is: a block anchor by its block id, a hash
  // anchor by the text hash. If two devices each started one, a block-id
  // match wins, then the most recently updated.
  paragraphThread(path: string, sectionText: string): Thread | undefined {
    const candidates = this.paragraphThreads(path);
    if (!candidates.length) return undefined;
    const id = trailingBlockId(sectionText);
    const keys = new Set<string>([`h:${paragraphHash(sectionText)}`]);
    if (id) keys.add(`b:${id}`);
    const hits = candidates.filter((th) => keys.has(paragraphKey(th.anchor as ParagraphAnchor)));
    hits.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    return hits.find((th) => id && (th.anchor as ParagraphAnchor).blockId === id) ?? hits[0];
  }

  paragraphQuestionCount(threadId: string): number {
    return questionCount(this.get(threadId));
  }

  // 孤立判斷: where the thread's paragraph is now (block id → hash), or
  // why it's orphaned (note deleted, paragraph gone). `edited` drives the
  // 「原文已修改」 banner. Null for unknown / non-paragraph threads.
  async paragraphStatus(threadId: string): Promise<AnchorResolution | null> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    if (!thread || thread.anchor.kind !== "paragraph") return null;
    return this.requireAnchors().resolve(thread.anchor);
  }

  // Asks about a paragraph. The first question about a section creates
  // its anchor (block mode writes ` ^vt-xxxxxx` into the note) and the
  // thread; later ones reuse them. Resolves to the thread id, or null when
  // nothing was sent (unknown thread, the thread is busy, or the same
  // section's anchor is still being created by another call).
  async askParagraph(target: ParagraphTarget, req: ParagraphAsk): Promise<string | null> {
    const anchors = this.requireAnchors();
    await this.ensureLoaded();
    if (this.disposed) return null;

    let thread = "threadId" in target ? this.get(target.threadId) : this.paragraphThread(target.path, target.text);
    if ("threadId" in target && !thread) return null;
    if (thread && thread.anchor.kind !== "paragraph") return null;

    let lock: string | null = null;
    let anchor: ParagraphAnchor;
    if (thread?.anchor.kind === "paragraph") {
      anchor = thread.anchor;
    } else {
      const ref = target as SectionRef;
      lock = `${ref.path}\n${ref.lineStart}`;
      if (this.creating.has(lock)) return null;
      this.creating.add(lock);
      try {
        anchor = await anchors.create(ref);
      } catch (e) {
        this.creating.delete(lock);
        throw e;
      }
      // The caller's text may predate the ^vt id an earlier question wrote:
      // keep using the thread already bound to that id.
      const blockId = anchor.blockId;
      thread = blockId
        ? this.paragraphThreads(ref.path).find((th) => th.anchor.kind === "paragraph" && th.anchor.blockId === blockId)
        : undefined;
      if (thread?.anchor.kind === "paragraph") anchor = thread.anchor;
    }

    let threadId: string;
    try {
      if (thread && this.isBusy(thread.id)) return null;
      threadId = thread?.id ?? PARAGRAPH_THREAD_PREFIX + this.newId();
      const where = await anchors.resolve(anchor);
      const input = paragraphInput(anchor, where, {
        question: req.question,
        selection: req.selection,
        // Auto-imported exam words aren't learned yet: still explain them.
        knownWords: this.deps.store.entries.filter((e) => e.origin !== "wordlist").map((e) => e.word),
      });
      await this.ask({
        threadId,
        anchor,
        taskId: req.taskId,
        input,
        display: this.displayFor(req),
        question: req.question,
        selection: req.selection,
      });
    } finally {
      // Held until the new thread is registered, so a double click can't
      // open a second one.
      if (lock) this.creating.delete(lock);
    }
    return threadId;
  }

  async retryParagraph(threadId: string, turnId: string): Promise<void> {
    const question = this.dropFailedRound(this.get(threadId), turnId);
    if (!question?.taskId) return;
    await this.askParagraph({ threadId }, { taskId: question.taskId, question: question.question, selection: question.selection });
  }

  // 文章改名 (規劃書 06 §4.6): paragraph anchors follow the note; a folder
  // rename moves every note under it. Returns how many threads moved.
  // ─── Whole-note discussions (1030 #4 複習這篇筆記) ─────────────────────

  // The note's discussion: the live one anchored to it, else the id a first
  // question will create (the hash of the path; a deleted one's id isn't reused).
  noteThreadId(path: string): string {
    const live = this.threads.find((th) => !th.deletedAt && th.anchor.kind === "note" && th.anchor.path === path);
    if (live) return live.id;
    const base = `note:${sha1(path).slice(0, 12)}`;
    let id = base;
    for (let n = 2; this.threads.some((th) => th.id === id); n++) id = `${base}-${n}`;
    return id;
  }

  noteThread(path: string): Thread | undefined {
    return this.threads.find((th) => !th.deletedAt && th.anchor.kind === "note" && th.anchor.path === path);
  }

  async askNote(path: string, req: { taskId: string; question?: string; selection?: string }): Promise<string | null> {
    await this.ensureLoaded();
    if (this.disposed) return null;
    const content = await this.deps.notes.read(path);
    if (content === null) return null;
    const threadId = this.noteThreadId(path);
    if (this.isBusy(threadId)) return null;
    const paragraphs = splitParagraphSpans(content).map((s) => plainParagraph(s.text));
    const input: NoteInput = { article: { title: noteTitle(path), paragraphs } };
    if (req.question) input.question = req.question;
    // 〔學習狀況〕: this note's saved words and its paragraph discussions.
    const words = this.deps.store.entries
      .filter((e) => !e.deletedAt && e.source?.path === path)
      .map((e) => ({ word: e.word, srs: e.srs, thread: this.wordThread(e.id) }));
    input.learner = noteLearnerContext(content, words, this.paragraphThreads(path), this.clock());
    await this.ask({
      threadId,
      anchor: { kind: "note", path },
      taskId: req.taskId,
      input,
      display: this.displayFor(req),
      question: req.question,
      selection: req.selection,
    });
    return threadId;
  }

  async retryNote(path: string, turnId: string): Promise<void> {
    const question = this.dropFailedRound(this.get(this.noteThreadId(path)), turnId);
    if (!question?.taskId) return;
    await this.askNote(path, { taskId: question.taskId, question: question.question, selection: question.selection });
  }

  async renameParagraphPath(oldPath: string, newPath: string): Promise<number> {
    await this.ensureLoaded();
    let moved = 0;
    // The whole-note discussions follow the note too (1030 #4).
    for (const th of this.threads) {
      if (th.deletedAt || th.anchor.kind !== "note") continue;
      const a = th.anchor;
      const next = a.path === oldPath ? newPath : a.path.startsWith(`${oldPath}/`) ? newPath + a.path.slice(oldPath.length) : null;
      if (next === null) continue;
      th.anchor = { kind: "note", path: next };
      this.changed(th);
    }
    for (const th of this.paragraphThreads()) {
      const a = th.anchor as ParagraphAnchor;
      let next: string | null = null;
      if (a.path === oldPath) next = newPath;
      else if (a.path.startsWith(`${oldPath}/`)) next = newPath + a.path.slice(oldPath.length);
      if (next === null) continue;
      th.anchor = { ...a, path: next };
      this.changed(th);
      moved++;
    }
    return moved;
  }

  // 重新綁定: points a discussion (typically an orphaned one) at another
  // section, anchoring it the way a first question would. The turns stay.
  async rebindParagraph(threadId: string, ref: SectionRef): Promise<boolean> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    if (!thread || thread.anchor.kind !== "paragraph" || this.isBusy(threadId)) return false;
    thread.anchor = await this.requireAnchors().create(ref);
    this.changed(thread);
    return true;
  }

  // 刪除: tombstones the whole thread (kept on disk so a merge with another
  // device's copy can't bring it back). Note deletion itself never calls
  // this — orphaned discussions stay until the user decides (§4.6).
  async deleteThread(threadId: string): Promise<void> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    if (!thread) return;
    if (this.isBusy(threadId)) this.stop(threadId);
    thread.deletedAt = this.nowIso();
    this.changed(thread);
  }

  // 刪除一問一答 (1006 #20): tombstones the user turn and the assistant
  // turn right after it — the same two-turn tombstone dropFailedRound
  // uses for a retry, so a merge with another device treats it exactly
  // like that one (deletedAt + a bumped updatedAt beats an older live
  // copy, store/threads §4.3). `turnId` may name either half of the
  // pair; a question with no answer yet (or one a retry already
  // tombstoned) is tombstoned alone. If the answer had been pinned to
  // the grammar note, the pinned text is removed too — restoreTurnPair
  // puts it back.
  //
  // This still fires "thread:upsert" like every other edit here
  // (dropFailedRound, setFeedback…) — it is not a new question. A
  // listener that only cares about new questions (Y's auto-like) should
  // compare the live user-turn count before vs. after
  // (liveTurns(thread).filter(t => t.role === "user").length) rather
  // than treat every upsert as one.
  async deleteTurnPair(threadId: string, turnId: string): Promise<void> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    if (!thread) return;
    const pair = findTurnPair(liveTurns(thread), turnId);
    if (!pair) return;
    const active = this.active.get(threadId);
    if (active && pair.assistant?.id === active.id) return; // still streaming — nothing to delete yet

    const now = this.nowIso();
    pair.user.deletedAt = now;
    pair.user.updatedAt = now;
    if (pair.assistant) {
      pair.assistant.deletedAt = now;
      pair.assistant.updatedAt = now;
    }

    const entry = pair.assistant?.pinnedToGrammar ? this.wordEntryOf(thread) : undefined;
    if (entry && pair.assistant) {
      const text = pinText(pair.assistant.content);
      if (text) entry.grammar = removePin(entry.grammar ?? "", text);
    }
    this.changed(thread);
    if (entry) await this.deps.store.touch(entry);
  }

  // 復原 (undo.deletedQa): clears the tombstone deleteTurnPair set.
  // Bumping updatedAt — not just clearing deletedAt — matters for the
  // merge: a copy of this pair still tombstoned on another, not-yet-
  // synced device would otherwise look "just as new" as the restore, and
  // on the next sync the tombstone could win back over the restore
  // (store/threads.ts §4.3 — see its tests for the merge-direction check
  // this depends on). If the pinned answer's text is still missing from
  // the grammar note, it's added back (addPin is a no-op if the user has
  // since edited it in by hand).
  async restoreTurnPair(threadId: string, turnId: string): Promise<void> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    if (!thread) return;
    const pair = findTurnPair(thread.turns, turnId);
    if (!pair?.user.deletedAt) return; // not actually deleted — nothing to undo

    const now = this.nowIso();
    delete pair.user.deletedAt;
    pair.user.updatedAt = now;
    if (pair.assistant) {
      delete pair.assistant.deletedAt;
      pair.assistant.updatedAt = now;
    }

    const entry = pair.assistant?.pinnedToGrammar ? this.wordEntryOf(thread) : undefined;
    if (entry && pair.assistant) {
      const text = pinText(pair.assistant.content);
      if (text) entry.grammar = addPin(entry.grammar ?? "", text);
    }
    this.changed(thread);
    if (entry) await this.deps.store.touch(entry);
  }

  // Shared by deleteTurnPair/restoreTurnPair: only word threads carry a
  // VocabEntry to edit (anchor.kind === "word") — paragraph and trivia
  // answers are never pinned, so there's nothing to look up there.
  private wordEntryOf(thread: Thread): VocabEntry | undefined {
    const { anchor } = thread;
    if (anchor.kind !== "word") return undefined;
    return this.deps.store.entries.find((e) => e.id === anchor.entryId);
  }

  private requireAnchors(): NonNullable<ThreadServiceDeps["anchors"]> {
    if (!this.deps.anchors) throw new Error("ThreadService: paragraph anchors are not configured");
    return this.deps.anchors;
  }

  // 釘選到文法提示: appends the answer (minus its 「你問的是」 line) to the
  // entry's grammar note; unpinning removes that same text again if the
  // user hasn't edited it away.
  async setPinned(entry: VocabEntry, turnId: string, pinned: boolean): Promise<void> {
    const thread = this.wordThread(entry.id);
    const turn = thread?.turns.find((x) => x.id === turnId);
    if (!thread || !turn || turn.role !== "assistant" || !!turn.pinnedToGrammar === pinned) return;
    const text = pinText(turn.content);
    if (!text) return;
    entry.grammar = pinned ? addPin(entry.grammar ?? "", text) : removePin(entry.grammar ?? "", text);
    turn.pinnedToGrammar = pinned;
    turn.updatedAt = this.nowIso();
    this.changed(thread);
    await this.deps.store.touch(entry);
  }

  // 👍 👎 on an answer (冷知識 L7). undefined clears it.
  async setFeedback(threadId: string, turnId: string, feedback: Turn["feedback"]): Promise<void> {
    await this.ensureLoaded();
    const thread = this.get(threadId);
    const turn = thread?.turns.find((x) => x.id === turnId && !x.deletedAt);
    if (!thread || !turn || turn.role !== "assistant" || turn.feedback === feedback) return;
    if (feedback) turn.feedback = feedback;
    else delete turn.feedback;
    turn.updatedAt = this.nowIso();
    this.changed(thread);
  }

  private nowIso(): string {
    return this.clock().toISOString();
  }

  private changed(thread: Thread): void {
    thread.updatedAt = this.nowIso();
    thread.rev = (thread.rev ?? 0) + 1;
    this.events.emit("thread:upsert", thread);
    this.scheduleWrite();
  }

  private scheduleWrite(): void {
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.pendingWrite = this.write();
    }, WRITE_DEBOUNCE_MS);
  }

  private async write(): Promise<void> {
    try {
      // Read-merge-write: threads.json may have synced in from another
      // device since we last read it, and a plain write would drop its turns.
      this.threads = mergeThreads(this.threads, await this.readDisk());
      await this.deps.storage.writeShard<ThreadsShard>(THREADS_SHARD, { threads: this.threads });
    } catch (e) {
      console.error("Vocab Tracker: couldn't save threads", e);
    }
  }

  async flush(): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
      this.pendingWrite = this.write();
    }
    await this.pendingWrite;
  }

  // Plugin unload: whatever is still streaming is saved as stopped with
  // the text received so far (the aborted request's own error handler
  // would run too late, after the final flush).
  dispose(): void {
    for (const [threadId, turn] of this.active) {
      turn.content = this.partial.get(turn.id) ?? "";
      turn.status = "aborted";
      const thread = this.get(threadId);
      if (thread) this.changed(thread);
    }
    this.disposed = true;
    this.active.clear();
    this.partial.clear();
  }
}
