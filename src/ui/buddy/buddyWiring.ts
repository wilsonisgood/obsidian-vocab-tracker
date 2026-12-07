import type VocabTrackerPlugin from "../../../main";
import { t } from "../../core/i18n";
import { Platform, TFile, type WorkspaceLeaf } from "obsidian";
import { topicById } from "../../core/grammar/catalog";
import { actualDailyMinutes, minutesReminder, todayThings, type TodayProviders } from "../../core/goals/today";
import { activeStagedGoals, currentStage, goalTopicIds, isStaged, stageDay, stageLength, stageProgress } from "../../core/goals/stages";
import { goalOrigin } from "../../core/goals/model";
import { localDayOf } from "../../core/learner/reading";
import { looksTired, pickSurprise, surpriseHintText, type SurpriseMode } from "../../core/buddy/surprise";
import { goalsContextText } from "../../core/buddy/goalsContext";
import type { NavTarget } from "../../core/buddy/navTargets";
import { orbPageOf, type OrbPage } from "../../core/buddy/orbPage";
import { refKey } from "../../core/buddy/cards";
import { batchHarvestText, batchLine } from "../../core/learner/buddyArchive";
import type { NotebookDeps } from "./notebook";
import { careSignals } from "../../core/buddy/care";
import { pickSong } from "../../core/buddy/songs";
import { appendMemory, surpriseVoteMemory } from "../../core/learner/buddyDigest";
import { agreeReduce, careCardView, declineCare, startHoliday, type CareCardDeps } from "./careCard";
import { senseById } from "../../core/poly/catalog";
import type { FocusRef, Track } from "../../core/model/learner";
import type { SurpriseKind } from "../../core/model/thread";
import { ENTRY_FILES, type EntryFileId } from "../../services/files/entryFiles";
import { isNewCard } from "../../services/srs/queue";
import { GALAXY_VIEW_TYPE } from "../galaxy/GalaxyView";
import { VOCAB_VIEW_TYPE } from "../sidebar/VocabSidebarView";
import { openPluginSettings } from "../kit/openSettings";
import { orbScope } from "./orbModel";
import type { StageBarView } from "./stageBar";
import type { BuddyPageHooks } from "./pageHooks";
import type { OrbDeps } from "./BuddyOrb";

// 規劃書 18 P2: the one place the plugin hands its navigation, 今天 3 件事,
// stage bar, surprise and digest knowledge points to ThreadService, the
// Buddy page hooks and the orb. All reads are lazy (the learner store
// loads after the ThreadService is built).

const L = {
  hint: {
    flashcards: "複習單字卡",
    families: "看字族樹",
    verbs: "查動詞用法",
    trivia: "看單字冷知識",
    dna: "看字根字首",
    grammar: "文法地圖與我的目標",
    practice: "練習中心",
    polysemy: "一字多義地圖",
    buddy: "和 Buddy 聊天",
  } satisfies Record<EntryFileId, string>,
  goal: "我的目標",
  topic: "文法主題",
};

const TRACKS: readonly Track[] = ["grammar", "poly", "vocab", "mix", "para"];
const MAX_REFS = 60;

export class BuddyWiring {
  private orbThread: string | null = null;
  // 照顧心態: the welcome-back card is answered once per session.
  private welcomed = false;

  constructor(private plugin: VocabTrackerPlugin) {}

  // ── 導航 ──────────────────────────────────────────────────────

  navTargets(): NavTarget[] {
    const p = this.plugin;
    const out: NavTarget[] = ENTRY_FILES.map((d) => ({ id: `page:${d.id}`, label: d.name, hint: L.hint[d.id] }));
    for (const tr of TRACKS) out.push({ id: `practice:${tr}`, label: t(`buddy.nav.practice.${tr}` as const), hint: "" });
    for (const g of (p.learner?.goals() ?? []).filter((x) => !x.doneAt && !x.deletedAt)) {
      const title = g.title.zh || g.text;
      out.push({ id: `goal:${g.id}`, label: title, hint: L.goal });
      for (const id of isStaged(g) ? goalTopicIds(g) : []) {
        const t = topicById(id);
        if (t && !out.some((x) => x.id === `topic:${id}`)) out.push({ id: `topic:${id}`, label: t.title, hint: L.topic });
      }
    }
    return out;
  }

  // 18b U2: the 【目前的目標】 block of Buddy's background.
  goalsContext(): string {
    const p = this.plugin;
    const providers = p.stageProviders();
    return goalsContextText({
      goals: p.learner?.goals() ?? [],
      now: new Date(),
      progress: (g, stage) => stageProgress(g, stage, providers),
      topicTitle: (id) => topicById(id)?.title,
      today: this.stageBar().today,
    });
  }

  go(id: string): void {
    const p = this.plugin;
    const at = id.indexOf(":");
    const kind = id.slice(0, at);
    const rest = id.slice(at + 1);
    if (kind === "page" && ENTRY_FILES.some((d) => d.id === rest)) void p.openEntryFile(rest as EntryFileId);
    else if (kind === "practice" && (TRACKS as readonly string[]).includes(rest)) void p.openPracticeTab(rest as Track);
    else if (kind === "goal") void p.openGoal(rest);
    else if (kind === "topic" && topicById(rest)) void p.grammarPages.open(rest);
  }

  // ── 今天 3 件事 + 階段列 ────────────────────────────────────────

  private todayProviders(now: Date): TodayProviders {
    const p = this.plugin;
    const stageState = p.stageProviders().wordState;
    return {
      // Scheduled (non-new) cards the review queue offers right now.
      dueCards: () => p.srs.queue().filter((e) => !isNewCard(e)).length,
      addedToday: (goalId) => {
        const origin = goalOrigin(goalId);
        return p.store.entries
          .filter((e) => !e.deletedAt && e.origin === origin && e.createdAt && localDayOf(new Date(e.createdAt)) === localDayOf(now))
          .map((e) => e.word.trim().toLowerCase());
      },
      wordState: stageState,
      grammarAnsweredToday: (topicIds) => {
        const today = localDayOf(now);
        return p.learner
          .learnEvents({ track: "grammar" })
          .filter((e) => localDayOf(new Date(e.at)) === today && topicIds.some((id) => e.focus.id === id || e.focus.id.startsWith(`${id}/`))).length;
      },
    };
  }

  stageBar(): StageBarView {
    const p = this.plugin;
    const now = new Date();
    const goals = p.learner?.goals() ?? [];
    const active = activeStagedGoals(goals);
    const dueCount = p.srs.queue().filter((e) => !isNewCard(e)).length;
    const care = p.learner?.care();
    const events = p.learner?.learnEvents() ?? [];
    const view: StageBarView = {
      goals: active.map((g) => {
        const s = currentStage(g);
        const n = s ? (g.stages?.indexOf(s) ?? 0) + 1 : 0;
        return { title: g.title.zh || g.text, stage: s ? t("buddy.nav.stage", { n, title: s.title }) : undefined, day: s ? t("buddy.nav.day", { d: stageDay(s, now), n: stageLength(s) }) : undefined };
      }),
      today: todayThings(goals, this.todayProviders(now)),
      reminder: active.length ? minutesReminder(p.store.settings.learner?.dailyMinutes ?? 15, this.actualMinutes(now)) : null,
    };
    if (p.learner) {
      const card = careCardView({ signals: careSignals(events, dueCount, now), care, events, dueCount, now, welcomed: this.welcomed });
      view.care = card;
      view.careDeps = this.careDeps(card?.kind);
    }
    return view;
  }

  // What the care card's buttons write. Each reads the care state afresh.
  private careDeps(kind: "reduce" | "holiday" | "welcome" | undefined): CareCardDeps {
    const l = this.plugin.learner;
    return {
      yes: () => {
        if (kind === "welcome") this.welcomed = true;
        else l.setCare(agreeReduce(l.care(), new Date()));
      },
      no: () => {
        if (kind === "welcome") this.welcomed = true;
        else l.setCare(declineCare(l.care(), new Date()));
      },
      holiday: (days) => l.setCare(startHoliday(l.care(), new Date(), days)),
    };
  }

  actualMinutes(now = new Date()): number | null {
    return this.plugin.learner ? actualDailyMinutes(this.plugin.learner.learnEvents(), now) : null;
  }

  activeGoals(): { goalId: string; stageId?: string }[] {
    return activeStagedGoals(this.plugin.learner?.goals() ?? []).map((g) => ({ goalId: g.id, stageId: currentStage(g)?.id }));
  }

  // ── 小驚喜 ────────────────────────────────────────────────────

  private firstToday(now: Date): boolean {
    const today = localDayOf(now);
    return !this.plugin.threads
      .buddyThreads()
      .some((th) => th.turns.some((t) => t.role === "user" && !t.deletedAt && localDayOf(new Date(t.at)) === today));
  }

  surpriseHint(text: string): { kind: SurpriseKind; hint: string } | null {
    const p = this.plugin;
    const now = new Date();
    const tired = looksTired(text);
    const prefs = p.learner?.buddyPrefs();
    const mode: SurpriseMode = p.store.settings.learner?.surprise ?? "sometimes";
    const kind = pickSurprise({ mode, lastAt: prefs?.surpriseAt, votes: prefs?.votes ?? [], signals: { firstToday: this.firstToday(now), tired }, now, random: Math.random });
    const song = kind === "song" ? pickSong(p.store.settings.learner?.level ?? "", Math.random) : undefined;
    return kind ? { kind, hint: surpriseHintText(kind, tired, song) } : null;
  }

  onSurpriseShown(_kind: SurpriseKind): void {
    const l = this.plugin.learner;
    const prefs = l.buddyPrefs();
    l.setBuddyPrefs({ votes: [], ...prefs, surpriseAt: new Date().toISOString() });
  }

  onSurpriseVote(kind: SurpriseKind, verdict: "like" | "less"): void {
    const l = this.plugin.learner;
    const prefs = l.buddyPrefs();
    l.setBuddyPrefs({ ...prefs, votes: [...(prefs?.votes ?? []), { kind, verdict, at: new Date().toISOString() }] });
    // 長期記憶: the vote also becomes one remembered line (「喜歡詩詞」).
    l.setBuddyMemory(appendMemory(l.buddyMemory(), [surpriseVoteMemory(kind, verdict)], new Date()));
  }

  // ── 整理時的知識點 ─────────────────────────────────────────────

  // Current stage of each active goal: its grammar objectives, senses, words.
  private refList(): { id: string; label: string; ref: FocusRef }[] {
    const p = this.plugin;
    const out: { id: string; label: string; ref: FocusRef }[] = [];
    const add = (kind: FocusRef["kind"], id: string, label: string) => {
      const key = `${kind}:${id}`;
      if (out.length < MAX_REFS && !out.some((x) => x.id === key)) out.push({ id: key, label, ref: { kind, id } });
    };
    for (const g of activeStagedGoals(p.learner?.goals() ?? [])) {
      for (const pr of currentStage(g)?.practices ?? []) {
        if (pr.kind === "grammar") {
          for (const tid of pr.topicIds) {
            const topic = topicById(tid);
            for (const o of topic?.objectives ?? []) add("grammar-objective", `${tid}/${o.id}`, `${topic?.title}：${o.text}`);
          }
        } else if (pr.kind === "poly") {
          for (const sid of pr.senseIds) {
            const s = senseById(sid);
            if (s) add("sense", sid, `${s.word}：${s.zh}`);
          }
        } else if (pr.kind === "vocab") {
          for (const w of pr.words) {
            const e = p.store.entries.find((x) => !x.deletedAt && x.word.trim().toLowerCase() === w);
            if (e) add("word", e.id, e.word);
          }
        }
      }
    }
    return out;
  }

  digestRefs(): string {
    return this.refList().map((r) => `${r.id} — ${r.label}`).join("\n");
  }

  validRef(id: string): FocusRef | null {
    return this.refList().find((r) => r.id === id)?.ref ?? null;
  }

  // ── 知識點卡 (規劃書 18 P3 §6.2 ③) ─────────────────────────────

  // Readable name of a knowledge point key; the key itself when unknown.
  knowledgeLabel(key: string): string {
    const at = key.indexOf(":");
    const kind = key.slice(0, at);
    const id = key.slice(at + 1);
    if (kind === "grammar" || kind === "grammar-objective") {
      const [tid, oid] = id.split("/");
      const topic = topicById(tid);
      if (!topic) return key;
      const o = oid ? topic.objectives?.find((x) => x.id === oid) : undefined;
      return o ? `${topic.title}：${o.text}` : topic.title;
    }
    if (kind === "sense") {
      const s = senseById(id);
      return s ? `${s.word}：${s.zh}` : key;
    }
    if (kind === "word") return this.plugin.store.entries.find((e) => e.id === id && !e.deletedAt)?.word ?? key;
    return key;
  }

  // 「最近 8 題答對 6 題」 for one card; undefined when it has no answers.
  practiceStatus(key: string): string | undefined {
    const l = this.plugin.learner;
    if (!l) return undefined;
    const recent = l.learnEvents().filter((e) => refKey(e.focus) === key).slice(-8);
    if (!recent.length) return undefined;
    return t("buddy.notebook.practiceRecent", { n: recent.length, ok: recent.filter((e) => e.result === "correct").length });
  }

  practiceKey(key: string): void {
    const p = this.plugin;
    const at = key.indexOf(":");
    const kind = key.slice(0, at);
    const id = key.slice(at + 1);
    if (kind === "sense") {
      const word = senseById(id)?.word;
      if (word) p.learner.setFilter("poly", { words: [word], levels: [], excluded: [] });
      void p.openPracticeTab("poly");
    } else if (kind === "word") void p.openPracticeTab("vocab");
    else void p.openPracticeTab("grammar");
  }

  // The daily note's 「這次的收穫」 of one tidied batch.
  async readNoteSection(path: string, threadId: string, start: number): Promise<string | undefined> {
    const md = await this.plugin.readNote(path);
    return md ? batchHarvestText(md, threadId, start) : undefined;
  }

  async openNoteAt(path: string, threadId: string, start: number): Promise<void> {
    const p = this.plugin;
    const file = p.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const md = await p.readNote(path);
    const line = md ? batchLine(md, threadId, start) : -1;
    const leaf = p.app.workspace.getLeaf(false);
    await leaf.openFile(file, line >= 0 ? { eState: { line } } : undefined);
  }

  notebookDeps(): NotebookDeps {
    const p = this.plugin;
    const cs = p.cardService;
    return {
      cards: () => cs.views(),
      goals: () => p.learner.goals(),
      log: () => p.learner.topicLog(),
      practiceStatus: (key) => this.practiceStatus(key),
      openNote: (e) => {
        if (e.notePath) void this.openNoteAt(e.notePath, e.threadId, e.start);
      },
      practice: (key) => this.practiceKey(key),
      rename: (key, title) => cs.rename(key, title),
      hide: (key, hidden) => cs.hide(key, hidden),
      merge: (from, into) => cs.merge(from, into),
      label: (key) => this.knowledgeLabel(key),
    };
  }

  // ── Buddy 頁 ──────────────────────────────────────────────────

  pageHooks(): BuddyPageHooks {
    return {
      stageBar: () => this.stageBar(),
      navTargets: () => this.navTargets(),
      go: (id) => this.go(id),
      openSettings: () => this.openSettings(),
      notebook: () => this.notebookDeps(),
      voteSurprise: (threadId, turnId, verdict) => this.plugin.threads.setSurpriseVerdict(threadId, turnId, verdict),
    };
  }

  openSettings(): void {
    openPluginSettings(this.plugin.app, this.plugin.manifest.id);
  }

  // ── 懸浮球 ────────────────────────────────────────────────────

  scope(leaf: WorkspaceLeaf | null): { show: boolean; page?: OrbPage } {
    const p = this.plugin;
    const view = leaf?.view;
    const viewType = view?.getViewType();
    const path = (view as { file?: { path?: string } } | undefined)?.file?.path;
    const show = orbScope({
      path,
      viewType,
      folder: p.files.paths().folder,
      buddyPath: p.files.entryFilePath("buddy"),
      viewTypes: [GALAXY_VIEW_TYPE, VOCAB_VIEW_TYPE],
    });
    if (!show) return { show: false };
    const paths = p.files.paths();
    const page = orbPageOf({
      path,
      viewType,
      folder: paths.folder,
      wordsFolder: paths.words,
      grammarMapPath: p.files.entryFilePath("grammar"),
      entries: ENTRY_FILES.map((d) => ({ id: d.id, name: d.name, path: p.files.entryFilePath(d.id), hint: L.hint[d.id] })),
      views: [
        { type: GALAXY_VIEW_TYPE, label: t("buddy.place.galaxy") },
        { type: VOCAB_VIEW_TYPE, label: t("buddy.place.sidebar") },
      ],
    });
    return { show, ...(page ? { page } : {}) };
  }

  // The newest buddy conversation, else one fresh id (kept until it is used).
  currentThreadId(): string {
    const th = this.plugin.threads;
    const live = th.buddyThreads()[0];
    if (live) {
      this.orbThread = null;
      return live.id;
    }
    return (this.orbThread ??= th.newBuddyThreadId());
  }

  orbDeps(): OrbDeps {
    const p = this.plugin;
    return {
      app: p.app,
      enabled: () => p.ai.status() === "ready",
      scope: (leaf) => this.scope(leaf),
      threads: p.threads,
      ai: p.ai,
      selection: p.selection,
      currentThreadId: () => this.currentThreadId(),
      ask: (threadId, req) => p.threads.askBuddy(threadId, req),
      stageBar: () => this.stageBar(),
      navTargets: () => this.navTargets(),
      go: (id) => this.go(id),
      openBuddyPage: () => void p.openEntryFile("buddy"),
      openSettings: () => this.openSettings(),
      activeGoals: () => this.activeGoals(),
      memory: p.device,
      isMobile: () => Platform.isMobile,
    };
  }
}
