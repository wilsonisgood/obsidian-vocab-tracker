import type VocabTrackerPlugin from "../../../main";
import { Platform, type WorkspaceLeaf } from "obsidian";
import { topicById } from "../../core/grammar/catalog";
import { actualDailyMinutes, minutesReminder, todayThings, type TodayProviders } from "../../core/goals/today";
import { activeStagedGoals, currentStage, goalTopicIds, stageDay, stageLength } from "../../core/goals/stages";
import { goalOrigin } from "../../core/goals/model";
import { localDayOf } from "../../core/learner/reading";
import { looksTired, pickSurprise, surpriseHintText, type SurpriseMode } from "../../core/buddy/surprise";
import type { NavTarget } from "../../core/buddy/navTargets";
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
  practice: { grammar: "文法練習", poly: "多義字練習", vocab: "單字練習", mix: "綜合練習", para: "段落練習" } satisfies Record<Track, string>,
  goal: "我的目標",
  topic: "文法主題",
  stage: (n: number, title: string) => `階段 ${n}：${title}`,
  day: (d: number, n: number) => `第 ${d}／${n} 天`,
};

const TRACKS: readonly Track[] = ["grammar", "poly", "vocab", "mix", "para"];
const MAX_REFS = 60;

export class BuddyWiring {
  private orbThread: string | null = null;

  constructor(private plugin: VocabTrackerPlugin) {}

  // ── 導航 ──────────────────────────────────────────────────────

  navTargets(): NavTarget[] {
    const p = this.plugin;
    const out: NavTarget[] = ENTRY_FILES.map((d) => ({ id: `page:${d.id}`, label: d.name, hint: L.hint[d.id] }));
    for (const tr of TRACKS) out.push({ id: `practice:${tr}`, label: L.practice[tr], hint: "" });
    const goals = activeStagedGoals(p.learner?.goals() ?? []);
    for (const g of goals) {
      const title = g.title.zh || g.text;
      out.push({ id: `goal:${g.id}`, label: title, hint: L.goal });
      for (const id of goalTopicIds(g)) {
        const t = topicById(id);
        if (t && !out.some((x) => x.id === `topic:${id}`)) out.push({ id: `topic:${id}`, label: t.title, hint: L.topic });
      }
    }
    return out;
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
    const view: StageBarView = {
      goals: active.map((g) => {
        const s = currentStage(g);
        const n = s ? (g.stages?.indexOf(s) ?? 0) + 1 : 0;
        return { title: g.title.zh || g.text, stage: s ? L.stage(n, s.title) : undefined, day: s ? L.day(stageDay(s, now), stageLength(s)) : undefined };
      }),
      today: todayThings(goals, this.todayProviders(now)),
      reminder: active.length ? minutesReminder(p.store.settings.learner?.dailyMinutes ?? 15, this.actualMinutes(now)) : null,
    };
    return view;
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
    return kind ? { kind, hint: surpriseHintText(kind, tired) } : null;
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

  // ── Buddy 頁 ──────────────────────────────────────────────────

  pageHooks(): BuddyPageHooks {
    return {
      stageBar: () => this.stageBar(),
      navTargets: () => this.navTargets(),
      go: (id) => this.go(id),
      openSettings: () => this.openSettings(),
      voteSurprise: (threadId, turnId, verdict) => this.plugin.threads.setSurpriseVerdict(threadId, turnId, verdict),
    };
  }

  openSettings(): void {
    openPluginSettings(this.plugin.app, this.plugin.manifest.id);
  }

  // ── 懸浮球 ────────────────────────────────────────────────────

  private pageOf(path: string | undefined): string | undefined {
    if (!path) return undefined;
    const base = path.split("/").pop()?.replace(/\.md$/, "");
    return ENTRY_FILES.find((d) => d.name === base || this.plugin.files.entryFilePath(d.id) === path)?.id;
  }

  scope(leaf: WorkspaceLeaf | null): { show: boolean; page?: string } {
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
    const page = viewType === GALAXY_VIEW_TYPE ? "galaxy" : viewType === VOCAB_VIEW_TYPE ? "sidebar" : this.pageOf(path);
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
