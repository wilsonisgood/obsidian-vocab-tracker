import { Component, MarkdownView, setIcon, TFile, type App } from "obsidian";
import { t } from "../../core/i18n";
import { glossOf } from "../../core/learner/gloss";
import type { VocabEntry } from "../../core/model/entry";
import type { LearnEvent, NotePassage } from "../../core/model/learner";
import type { PracticeQuestion } from "../../core/model/practice";
import { correctCounts, quizScopeOf } from "../../core/reading/passage";
import { resolveWordlistSettings } from "../../core/model/wordlists";
import type { AiService } from "../../services/ai/AiService";
import { noteCustom } from "../../services/ai/tasks/note";
import { notePassageWrite } from "../../services/ai/tasks/notePassage";
import { runStructured } from "../../services/learn/structured";
import type { ScenarioService } from "../../services/practice/ScenarioService";
import type { ThreadService } from "../../services/threads/ThreadService";
import type { WordlistService } from "../../services/wordlists/WordlistService";
import type { VocabStore } from "../../core/store/VocabStore";
import type { NoteGlossCache } from "../word/noteGlossCache";
import { ChatPanel, createChatUiState } from "../chat/ChatPanel";
import type { SelectionTracker } from "../chat/SelectionTracker";
import { openPluginSettings } from "../kit/openSettings";
import { mountPassageTab } from "./PassageTab";
import { mountScrambleTab } from "./StoryScramble";
import { mountSentencesTab } from "./SentencesTab";
import type { SentencesHub } from "./sentencesMiniBar";
import { UnitWords } from "./storyWords";
import { mountScenarioPane } from "../blocks/practice/scenarioPane";
import { mountScenarioPlayer } from "../blocks/practice/scenarioPlayer";
import { toPlayerQuestion } from "../blocks/practice/scenarioQuestionView";
import { SCENARIO_MIN_WORDS } from "../blocks/practice/vocabFilterModel";
import { computeNoteScope } from "../sidebar/noteScope";
import { skipsBadges } from "./ParagraphBadges";
import { jumpToLine } from "./locateWord";
import {
  noteVocabRefs,
  paragraphLine,
  parseReviewPrefs,
  renameReviewPrefs,
  REVIEW_STORAGE_KEY,
  reviewPrefsOf,
  reviewProgress,
  vocabTabCount,
  serializeReviewPrefs,
  showsReview,
  type ReviewPrefs,
  type ReviewTab,
} from "./noteReviewModel";

// 「複習這篇筆記」(1030 #4): a collapsible panel right under the title of
// the user's own notes (reading view and Live Preview, desktop and iPhone).
// Collapsed it's one line; open it has three tabs — 生字集短文 (AI passage
// of the note's liked words; the ticked ones are what 單字 asks), 單字 (the
// practice hub's 情境練習 player, on this note's words only, in its own pool
// lane) and AI 討論 (one whole-note discussion: main idea, structure, free
// questions).
// Whether it's open and which tab is remembered per note, for good.
//
// Obsidian gives no slot under the title, so the panel's element is placed
// by hand: inside `.mod-header` after the title in reading view, after
// `.inline-title` (or before the content) in the editor, and moved along
// when the mode changes.

export interface NoteReviewHost {
  app: App;
  store: Pick<VocabStore, "entries" | "events" | "settings">;
  threads: ThreadService;
  ai: AiService;
  selection: SelectionTracker;
  wordlists: Pick<WordlistService, "cachedScan">;
  notes: { read(path: string): Promise<string | null> };
  noteGlosses: NoteGlossCache;
  learner: {
    ensureLoaded(): Promise<void>;
    learnEvents(opts?: { track?: "vocab" }): readonly LearnEvent[];
    notePassage(path: string): NotePassage | undefined;
    setNotePassage(p: NotePassage): void;
    renameNotePassage(oldPath: string, newPath: string): boolean;
    readingBetween(fromDay: string, toDay: string): readonly { path: string }[];
    upsertPracticeQuestions(qs: PracticeQuestion[]): void;
    events: { on(e: "gloss:change" | "event:add" | "passage:change", fn: () => void): () => void };
  };
  manifest: { id: string };
  frontmatterOf(path: string): Record<string, unknown> | null | undefined;
  noteScenario(path: string): ScenarioService;
  // 規劃書 19 挖空: redraw one note's reading view in place; forget its answers.
  rerenderKeepingScroll(view: MarkdownView): void;
  resetCloze(path: string): void;
  // 規劃書 20: the plugin-wide 愛心句 player.
  sentences: SentencesHub;
}

const SETTLE_MS = 120;
const PANEL_CLS = "vt-note-review";

interface Eligibility {
  key: string; // path + mtime + data signature
  show: boolean;
  scope: Set<string>;
}

export class NoteReviewPanels {
  private panels = new Map<MarkdownView, ReviewPanel>();
  private timer: number | null = null;
  private eligible = new Map<string, Eligibility>();
  private prefs: Map<string, ReviewPrefs>;
  private disposed = false;

  constructor(private host: NoteReviewHost) {
    this.prefs = parseReviewPrefs(host.app.loadLocalStorage(REVIEW_STORAGE_KEY));
  }

  attach(owner: Component): void {
    const { workspace, metadataCache, vault } = this.host.app;
    const later = () => this.schedule();
    owner.registerEvent(workspace.on("file-open", later));
    owner.registerEvent(workspace.on("layout-change", later));
    owner.registerEvent(workspace.on("active-leaf-change", later));
    owner.registerEvent(metadataCache.on("changed", later));
    owner.registerEvent(
      vault.on("rename", (f, oldPath) => {
        if (renameReviewPrefs(this.prefs, oldPath, f.path)) this.savePrefs();
        void this.host.learner.ensureLoaded().then(() => this.host.learner.renameNotePassage(oldPath, f.path));
        later();
      })
    );
    owner.register(this.host.store.events.on("data:changed", () => this.invalidate()));
    owner.register(this.host.threads.events.on("thread:upsert", () => this.invalidate()));
    workspace.onLayoutReady(later);
    owner.register(() => this.dispose());
  }

  prefsFor(path: string): ReviewPrefs {
    return reviewPrefsOf(this.prefs, path);
  }

  setPrefs(path: string, p: ReviewPrefs): void {
    this.prefs.set(path, p);
    this.savePrefs();
  }

  private savePrefs(): void {
    this.host.app.saveLocalStorage(REVIEW_STORAGE_KEY, serializeReviewPrefs(this.prefs));
  }

  private invalidate(): void {
    this.eligible.clear();
    this.schedule();
  }

  private schedule(): void {
    if (this.disposed) return;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.refresh();
    }, SETTLE_MS);
  }

  private async refresh(): Promise<void> {
    if (this.disposed) return;
    const seen = new Set<MarkdownView>();
    for (const leaf of this.host.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      seen.add(view);
      const file = view.file;
      const el = file ? await this.eligibility(file) : null;
      if (this.disposed) return;
      let panel = this.panels.get(view);
      if (!file || !el?.show) {
        if (panel) this.drop(view, panel);
        continue;
      }
      if (panel && panel.path !== file.path) {
        this.drop(view, panel);
        panel = undefined;
      }
      if (!panel) {
        panel = new ReviewPanel(this.host, this, file.path);
        panel.load();
        this.panels.set(view, panel);
      }
      panel.setScope(el.scope);
      panel.place(view);
    }
    for (const [view, panel] of this.panels) if (!seen.has(view)) this.drop(view, panel);
  }

  private drop(view: MarkdownView, panel: ReviewPanel): void {
    panel.unload();
    this.panels.delete(view);
    // 19 §1.5: answers aren't kept — the note closed (or left this view), so
    // its blanks start over next time.
    if (![...this.panels.values()].some((p) => p.path === panel.path)) this.host.resetCloze(panel.path);
  }

  // Shown on notes with a word of their own (本篇) or a discussion.
  private async eligibility(file: TFile): Promise<Eligibility | null> {
    if (file.extension !== "md") return null;
    const { store, threads } = this.host;
    await threads.ensureLoaded();
    const discussions = threads.paragraphThreads(file.path).length + (threads.noteThread(file.path) ? 1 : 0);
    const key = `${file.path}\n${file.stat.mtime}\n${store.entries.length}\n${discussions}`;
    const cached = this.eligible.get(file.path);
    if (cached?.key === key) return cached;
    const skip = skipsBadges(this.host.frontmatterOf(file.path));
    let scope = new Set<string>();
    if (!skip) {
      const hits = this.host.wordlists.cachedScan(file.path, file.stat.mtime)?.hits ?? [];
      let text: string | null;
      try {
        text = await this.host.notes.read(file.path);
      } catch {
        text = null;
      }
      const inflections = resolveWordlistSettings(store.settings.wordlists).inflections;
      scope = computeNoteScope(store.entries, hits, text, inflections);
      for (const e of store.entries) if (!e.deletedAt && e.source?.path === file.path) scope.add(e.id);
    }
    const out: Eligibility = { key, show: showsReview({ skip, words: scope.size, discussions }), scope };
    this.eligible.set(file.path, out);
    return out;
  }

  private dispose(): void {
    this.disposed = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    for (const [view, panel] of this.panels) this.drop(view, panel);
  }
}

class ReviewPanel extends Component {
  readonly root: HTMLElement;
  private body: HTMLElement | null = null;
  private scope = new Set<string>();
  private tabBodies = new Map<ReviewTab, { el: HTMLElement; owner: Component; refresh?: () => void }>();
  private observer: MutationObserver | null = null;
  private view: MarkdownView | null = null;
  private vocabTabEl: HTMLElement | null = null;
  private clozeShown = false;

  constructor(
    private host: NoteReviewHost,
    private panels: NoteReviewPanels,
    readonly path: string
  ) {
    super();
    this.root = createDiv({ cls: ["vt", PANEL_CLS] });
  }

  onload(): void {
    this.draw();
    this.register(
      this.host.learner.events.on("gloss:change", () => {
        this.updateCount();
        this.tabBodies.get("vocab")?.refresh?.();
      })
    );
    // An answer (here or in the practice hub) moves 「單字 (n)」 on.
    this.register(this.host.learner.events.on("event:add", () => this.updateCount()));
    void this.host.learner.ensureLoaded().then(() => this.updateCount());
    this.register(() => {
      this.observer?.disconnect();
      this.root.remove();
    });
  }

  setScope(scope: Set<string>): void {
    const changed = scope.size !== this.scope.size || [...scope].some((id) => !this.scope.has(id));
    this.scope = scope;
    if (!changed) return;
    this.updateCount();
    this.tabBodies.get("vocab")?.refresh?.();
    this.tabBodies.get("passage")?.refresh?.();
    this.tabBodies.get("scramble")?.refresh?.();
    this.tabBodies.get("sentences")?.refresh?.();
  }

  // Under the title of whichever mode the view shows now.
  place(view: MarkdownView): void {
    this.view = view;
    // The reading ↔ editing switch shows or hides the 挖空 switch.
    if (this.wantsCloze(view) !== this.clozeShown) this.draw();
    const target = slotFor(view);
    if (!target) return;
    if (this.root.parentElement !== target.parent || this.root.previousElementSibling !== target.after) {
      if (target.after) target.after.after(this.root);
      else target.parent.prepend(this.root);
    }
    // Reading view re-renders its sizer: put the panel back if it's dropped.
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => {
      if (!this.root.isConnected && this.view) this.place(this.view);
    });
    this.observer.observe(target.parent, { childList: true });
  }

  private prefs(): ReviewPrefs {
    return this.panels.prefsFor(this.path);
  }

  // 規劃書 19: the 挖空 switch sits at the right end of the head, only on a
  // story note (rf-source: story) in reading view.
  private wantsCloze(view: MarkdownView | null): boolean {
    return !!view && view.getMode() === "preview" && this.host.frontmatterOf(this.path)?.["rf-source"] === "story";
  }

  private isStory(): boolean {
    return this.host.frontmatterOf(this.path)?.["rf-source"] === "story";
  }

  private drawClozeSwitch(head: HTMLElement, on: boolean): void {
    const sw = head.createSpan({
      cls: "vt-nr-cloze",
      attr: { role: "switch", tabindex: "0", "aria-checked": String(on), "aria-label": t("noteReview.cloze.aria") },
    });
    sw.toggleClass("is-on", on);
    sw.createSpan({ cls: "vt-nr-cloze-label", text: t("noteReview.cloze.label") });
    sw.createSpan({ cls: "vt-nr-cloze-track" }).createSpan({ cls: "vt-nr-cloze-knob" });
    const flip = (e: Event) => {
      e.stopPropagation(); // not the head's collapse / expand
      const p = this.prefs();
      this.panels.setPrefs(this.path, { ...p, cloze: p.cloze === true ? undefined : true });
      this.host.resetCloze(this.path);
      // Re-render first: it reads the scroll position, and redrawing the
      // panel already moves it (device: 900 → 662 px).
      if (this.view) this.host.rerenderKeepingScroll(this.view);
      this.draw();
    };
    sw.addEventListener("click", flip);
    sw.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        flip(e);
      }
    });
  }

  private draw(): void {
    this.root.empty();
    const prefs = this.prefs();
    this.root.toggleClass("is-open", prefs.open);
    const head = this.root.createDiv({ cls: "vt-nr-head", attr: { role: "button", tabindex: "0" } });
    setIcon(head.createSpan({ cls: "vt-nr-arrow" }), prefs.open ? "chevron-down" : "chevron-right");
    head.createSpan({ cls: "vt-nr-title", text: t("noteReview.title") });
    this.clozeShown = this.wantsCloze(this.view);
    if (this.clozeShown) this.drawClozeSwitch(head, prefs.cloze === true);
    const toggle = () => {
      this.panels.setPrefs(this.path, { ...this.prefs(), open: !this.prefs().open });
      this.draw();
    };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    if (!prefs.open) {
      this.closeTabs();
      return;
    }
    this.body = this.root.createDiv({ cls: "vt-nr-body" });
    const tabs = this.body.createDiv({ cls: ["vt-pr-tabs", "vt-nr-tabs"], attr: { role: "tablist" } });
    const holder = this.body.createDiv({ cls: "vt-nr-tab-body" });
    const ids: ReviewTab[] = this.isStory() ? ["passage", "vocab", "sentences", "scramble", "ai"] : ["passage", "vocab", "sentences", "ai"];
    const active: ReviewTab = ids.includes(prefs.tab) ? prefs.tab : "vocab";
    for (const id of ids) {
      const btn = tabs.createEl("button", { cls: ["vt-pr-tab", "vt-nr-tab"], text: id === "scramble" ? t("noteReview.scramble.tab") : t(`noteReview.tab.${id}`) });
      if (id === "vocab") this.vocabTabEl = btn;
      btn.toggleClass("is-active", active === id);
      btn.addEventListener("click", () => {
        if (this.prefs().tab === id) return;
        this.panels.setPrefs(this.path, { ...this.prefs(), tab: id });
        this.draw();
      });
    }
    this.closeTabs();
    this.mountTab(active, holder);
    this.updateCount();
  }

  // The note's meanings in this note (語境意思), when read already.
  private glossFor(): (word: string) => { zh: string; pos?: string } | undefined {
    const file = this.host.app.vault.getAbstractFileByPath(this.path);
    const map = file instanceof TFile ? this.host.noteGlosses.get(file.path, file.stat.mtime) : null;
    return (w) => (map ? glossOf(map, w) : undefined);
  }

  // The ticked liked words of the 生字集短文 tab are what 單字 asks; with
  // none ticked, all of the note's words (規劃書 19 step 5).
  private quizScope(): Set<string> {
    const entries = this.host.store.entries as VocabEntry[];
    const liked = new Set(entries.filter((e) => e.liked === true && !e.deletedAt).map((e) => e.id));
    const checked = (this.host.learner.notePassage(this.path)?.checked ?? []).filter((id) => liked.has(id));
    return quizScopeOf(checked, this.scope);
  }

  // This round's reviewed words; a finished round starts over at (0).
  private progress(): { done: Set<string>; total: number } {
    const all = noteVocabRefs(this.host.store.entries as VocabEntry[], this.quizScope(), this.glossFor(), new Date(), Number.POSITIVE_INFINITY);
    const ids = new Set(all.map((r) => r.id));
    const events = this.host.learner.learnEvents({ track: "vocab" });
    let p = reviewProgress(ids, events, this.prefs().roundAt);
    if (p.restart) {
      this.panels.setPrefs(this.path, { ...this.prefs(), roundAt: new Date().toISOString() });
      p = reviewProgress(ids, events, this.prefs().roundAt);
    }
    return p;
  }

  // 「單字 (3)17」: 3 of the note's 17 words reviewed this round.
  private updateCount(): void {
    const el = this.vocabTabEl;
    if (!el?.isConnected) return;
    const { done, total } = this.progress();
    el.setText(`${t("noteReview.tab.vocab")} ${vocabTabCount(done.size, total)}`);
  }

  private closeTabs(): void {
    for (const { owner } of this.tabBodies.values()) this.removeChild(owner);
    this.tabBodies.clear();
  }

  private mountTab(tab: ReviewTab, holder: HTMLElement): void {
    const owner = this.addChild(new Component());
    const el = holder.createDiv({ cls: `vt-nr-${tab}` });
    const entry: { el: HTMLElement; owner: Component; refresh?: () => void } = { el, owner };
    this.tabBodies.set(tab, entry);
    if (tab === "ai") this.mountAi(el, owner);
    else if (tab === "scramble") entry.refresh = this.mountScramble(el, owner);
    else if (tab === "sentences") entry.refresh = this.mountSentences(el, owner);
    else if (tab === "passage") entry.refresh = this.mountPassage(el, owner);
    else entry.refresh = this.mountVocab(el, owner);
  }

  // 生字集短文: the passage of this note's liked words.
  private likedWords(): VocabEntry[] {
    return (this.host.store.entries as VocabEntry[]).filter((e) => e.liked === true && !e.deletedAt && this.scope.has(e.id));
  }

  private mountPassage(el: HTMLElement, owner: Component): () => void {
    el.addClass("vt-learn");
    const draw = mountPassageTab(el, owner, {
      path: this.path,
      liked: () => this.likedWords(),
      passage: () => this.host.learner.notePassage(this.path),
      save: (p) => this.host.learner.setNotePassage(p),
      correct: (ids) => correctCounts(this.host.learner.learnEvents({ track: "vocab" }), ids),
      aiStatus: () => this.host.ai.status(),
      write: (words) => this.writePassage(words),
      onChecked: () => this.updateCount(),
    });
    // Answers recolour the words; a heart added or removed changes the list.
    owner.register(this.host.learner.events.on("event:add", draw));
    owner.register(this.host.learner.events.on("passage:change", draw));
    owner.register(this.host.store.events.on("data:changed", draw));
    void this.host.learner.ensureLoaded().then(draw);
    return draw;
  }

  // 愛心句 (規劃書 20): every note.
  private mountSentences(el: HTMLElement, owner: Component): () => void {
    const refresh = mountSentencesTab(el, owner, {
      app: this.host.app,
      hub: this.host.sentences,
      path: this.path,
      entries: () => this.host.store.entries as VocabEntry[],
      inflections: () => resolveWordlistSettings(this.host.store.settings.wordlists).inflections,
      read: (path) => this.host.notes.read(path),
      frontmatterOf: (path) => this.host.frontmatterOf(path),
      visited: async () => {
        await this.host.learner.ensureLoaded();
        return this.host.learner.readingBetween("0000-00-00", "9999-99-99");
      },
    });
    owner.register(this.host.store.events.on("data:changed", refresh));
    return refresh;
  }

  // 拼句 (規劃書 19 §1.6): story notes only.
  private mountScramble(el: HTMLElement, owner: Component): () => void {
    const units = new UnitWords(this.host.app);
    const refresh = mountScrambleTab(el, owner, {
      path: this.path,
      scene: this.path.replace(/^.*\//, "").replace(/\.md$/i, ""),
      liked: () => this.likedWords(),
      inflections: () => resolveWordlistSettings(this.host.store.settings.wordlists).inflections,
      read: () => this.host.notes.read(this.path),
      frontmatter: () => this.host.frontmatterOf(this.path),
      unitWords: (fm) => units.of(this.path, fm),
      api: this.host.noteScenario(this.path),
      learner: this.host.learner,
    });
    return refresh;
  }

  private async writePassage(words: VocabEntry[]): Promise<string> {
    await this.host.learner.ensureLoaded();
    let body: string;
    try {
      body = (await this.host.notes.read(this.path)) ?? "";
    } catch {
      body = "";
    }
    const context = body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim().slice(0, 1500);
    const gloss = this.glossFor();
    const input = {
      title: this.path.replace(/^.*\//, "").replace(/\.md$/i, ""),
      context,
      level: this.host.store.settings.learner?.level ?? "",
      words: words.map((e) => {
        const g = gloss(e.word);
        return { word: e.word, pos: e.partOfSpeech, ...(g?.zh ? { zh: g.zh } : {}) };
      }),
    };
    return (await runStructured(this.host.ai, notePassageWrite, input)).value;
  }

  // 單字: the practice hub's scenario player alone — no filter bar, no
  // 錯題區 — on this note's words, in this note's own pool lane.
  private mountVocab(el: HTMLElement, owner: Component): () => void {
    el.addClass("vt-learn", "vt-pr");
    const api = this.host.noteScenario(this.path);
    let ready = false;
    const pane = mountScenarioPane(el, {
      track: "vocab",
      api,
      mountPlayer: mountScenarioPlayer,
      owner,
      toPlayer: (q) => toPlayerQuestion(q),
      aiStatus: () => this.host.ai.status(),
      idleText: () => t("noteReview.vocab.few", { n: SCENARIO_MIN_WORDS }),
    });
    const apply = () => {
      if (!ready) return;
      // Words not reviewed yet this round are asked first.
      const { done } = this.progress();
      const refs = noteVocabRefs(this.host.store.entries as VocabEntry[], this.quizScope(), this.glossFor(), new Date(), undefined, done);
      const req = refs.length >= SCENARIO_MIN_WORDS ? ({ track: "vocab", words: refs } as const) : null;
      pane.setRequest(req, req ? this.quizScope() : new Set());
    };
    owner.register(this.host.noteGlosses.onReady((p) => p === this.path && apply()));
    // After each answer the next refill asks the words not reviewed yet.
    owner.register(
      this.host.learner.events.on("event:add", () => {
        if (!ready) return;
        const refs = noteVocabRefs(this.host.store.entries as VocabEntry[], this.quizScope(), this.glossFor(), new Date(), undefined, this.progress().done);
        if (refs.length >= SCENARIO_MIN_WORDS) pane.updateRequest({ track: "vocab", words: refs });
      })
    );
    void this.host.learner.ensureLoaded().then(() => {
      ready = true;
      apply();
    });
    return apply;
  }

  // ¶n in an answer: scroll this note there (the iPhone question was 「不然
  // 不知道題目在問什麼」).
  private async jumpToParagraph(n: number): Promise<void> {
    const view = this.view;
    if (!view?.file || view.file.path !== this.path) return;
    const line = paragraphLine(view.getViewData(), n);
    if (line !== null) await jumpToLine(view, line);
  }

  // AI 討論: the note's whole-article discussion.
  private mountAi(el: HTMLElement, owner: Component): void {
    const { threads } = this.host;
    const chat = new ChatPanel(el, {
      app: this.host.app,
      threads,
      ai: this.host.ai,
      selection: this.host.selection,
      threadId: threads.noteThreadId(this.path),
      surface: "note",
      customTaskId: noteCustom.id,
      sourcePath: this.path,
      placeholder: t("noteReview.ai.placeholder"),
      state: createChatUiState(),
      attachSelection: false,
      send: async (req) => {
        await threads.askNote(this.path, { taskId: req.taskId, question: req.question });
      },
      retry: (turnId) => threads.retryNote(this.path, turnId),
      onParagraphRef: (n) => void this.jumpToParagraph(n),
      onOpenSettings: () => openPluginSettings(this.host.app, this.host.manifest.id),
    });
    owner.addChild(chat);
  }
}

// Where the panel goes in the view's current mode.
// Reading Feed puts its reading-percent badge (`.rf-pbadge`) right after the
// title too. Sit after it, not between it and the title: otherwise each
// plugin keeps moving its element back next to the title and the badge
// visibly jumps below the panel and back (2026-12-17).
function afterTitleBadges(title: Element): Element {
  let at = title;
  while (at.nextElementSibling?.classList.contains("rf-pbadge")) at = at.nextElementSibling;
  return at;
}

function slotFor(view: MarkdownView): { parent: HTMLElement; after: Element | null } | null {
  if (view.getMode() === "preview") {
    // Inside the header, not beside it: reading view lays its sections out
    // by heights it measured itself, so an element of ours between header and
    // sections pulled the scroll back by its height each time sections were
    // swapped in (1030: the jolt at headings).
    const header = view.previewMode.containerEl.querySelector<HTMLElement>(".markdown-preview-sizer > .mod-header");
    if (!header) return null;
    const title = header.querySelector(":scope > .inline-title");
    return { parent: header, after: title ? afterTitleBadges(title) : null };
  }
  const sizer = view.containerEl.querySelector<HTMLElement>(".markdown-source-view .cm-sizer");
  if (!sizer) return null;
  return { parent: sizer, after: sizer.querySelector(":scope > .inline-title") };
}
