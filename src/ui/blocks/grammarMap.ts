import { MarkdownRenderChild, Notice, type MarkdownPostProcessorContext } from "obsidian";
import { t } from "../../core/i18n";
import { GRAMMAR_TOPICS, topicById } from "../../core/grammar/catalog";
import { dueTopics, topicStatuses } from "../../core/grammar/progress";
import { difficultyDots, stageMark, stageTopics } from "../../core/grammar/routes";
import { recentSessions, sessionTotals, type PracticeSession } from "../../core/learner/recentPractice";
import type { ErrorTag, GrammarTopicStatus } from "../../core/model/grammar";
import type { GrammarNote, LearnEvent } from "../../core/model/learner";
import type { CefrLevel } from "../../core/model/settings";
import type { GrammarStore } from "../../services/grammar/GrammarStore";
import { errorTagLabel } from "../grammar/labels";
import type { GrammarFilter, GrammarPracticeApi } from "../grammar/practiceTypes";
import {
  initialMemory,
  memoryKey,
  parseMapParams,
  parseRouteMemory,
  ringDash,
  routeCards,
  sessionWhen,
  shownStage,
  statusLabel,
  type RouteCardView,
  type RouteMemory,
} from "./grammarMapModel";
import { guardReadingClicks, learnButton } from "./learnUi";
import { mountMistakeRedo, type MountPlayer } from "./practice/grammarTab";
import { filterForTopics, groupMistakes, mistakeCount, stageFilter } from "./practice/grammarTabModel";
import type { PlayerHandle } from "./practice/playerTypes";
import { GoalPage, type GoalPageDeps } from "../goals/GoalPage";

// ── vocab-grammar code block (規劃書 17 M1, was 第十五波 M) ────────
//
//   ```vocab-grammar
//   route: time   # optional: the route card opened the first time
//   stage: 2      # legacy: opens the routes with topics of that band
//   ```
//
// The grammar map (Grammar.md), top to bottom: Buddy 的話 (AI, §1.6), 最近
// 練習 (folded by default), the 11 能力路線 cards (folded by default; one
// opens in place to a step bar and the stage's topics), and the 錯題本.
// Which cards are open, the stage each shows and whether 最近練習 is open
// are remembered on this device per note (localStorage
// `vt-gr-routes:<note path>`), never synced.
//
// What the block needs is bundled in GrammarMapDeps so it never depends on
// the concrete VocabTrackerPlugin; registry.ts builds it.

// Buddy's note service (GrammarNoteService), as the map uses it.
export interface GrammarMapNote {
  note(): GrammarNote | undefined;
  refresh(): Promise<void>;
  isBusy(): boolean;
  failed(): boolean;
}

export interface GrammarMapDeps {
  grammar: Pick<GrammarStore, "ensureLoaded" | "attempts" | "questions" | "progress" | "events">;
  // LearnerProfile.level (plugin.settings.learner.level).
  level(): CefrLevel | "";
  // GrammarPages.open: the topic's page, created on first use.
  openTopic(topicId: string): void | Promise<void>;
  // 第十六波 H: the map's 錯題本 reads the pool service's mistakes and redoes
  // a group in place with the scenario player. Without `api` the 錯題本 is
  // left out; without `mountPlayer` 「重做這組」 opens the group's biggest
  // topic page.
  api?: Pick<GrammarPracticeApi, "mistakeQuestions" | "answer" | "skip" | "retire" | "events">;
  mountPlayer?: MountPlayer;
  // 「練這一關」／「接著練上次的」／「複習」 set the grammar filter and open
  // the practice hub's 文法 tab; without these they open a topic page.
  setGrammarFilter?(f: GrammarFilter): void;
  openPractice?(track: "grammar"): void;
  // 最近練習 + Buddy 的話 (規劃書 17 §1.6). Without it both are left out.
  recent?: {
    ensureLoaded(): Promise<void>;
    events(): LearnEvent[];
    note: GrammarMapNote;
    aiReady(): boolean;
    // Calls `fn` when the learner data or the note changes; returns the off.
    onChange(fn: () => void): () => void;
  };
  // 規劃書 17 M2: the 我的目標 tab. Without it the map has no tabs.
  goals?: {
    page: GoalPageDeps;
    // A goal another screen asked to show (GoalService.takeFocus).
    takeFocus(): string | null;
    onChange(fn: () => void): () => void;
  };
  // This device's storage for the card memory; defaults to localStorage.
  memory?: { load(key: string): string | null; save(key: string, value: string): void };
  now?(): Date;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K];
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.appendChild(el);
  return el;
}

// 圓形進度環 with 「m/n」 (mastered) in the middle; topics practised but
// not mastered yet fill a lighter arc after the mastered one.
function progressRing(parent: HTMLElement, m: number, p: number, n: number): void {
  const label = p ? t("grammar.map.ringPractised", { m, n, p }) : t("grammar.map.ring", { m, n });
  const ring = parent.createSpan({ cls: "vt-gr-ring", attr: { role: "img", "aria-label": label, title: label } });
  const s = svg(ring, "svg", { viewBox: "0 0 36 36", "aria-hidden": "true" });
  svg(s, "circle", { cx: "18", cy: "18", r: "15.5", class: "vt-gr-ring-track" });
  if (m + p > 0) svg(s, "circle", { cx: "18", cy: "18", r: "15.5", class: "vt-gr-ring-practised", "stroke-dasharray": ringDash(m + p, n) });
  if (m > 0) svg(s, "circle", { cx: "18", cy: "18", r: "15.5", class: "vt-gr-ring-fill", "stroke-dasharray": ringDash(m, n) });
  ring.createSpan({ cls: "vt-gr-ring-text", text: `${m}/${n}`, attr: { "aria-hidden": "true" } });
}

const localMemory = {
  load(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  save(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // private mode / quota: the map just won't remember
    }
  },
};

export function renderGrammarMap(deps: GrammarMapDeps, source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
  ctx.addChild(new GrammarMapBlock(el, deps, source, ctx.sourcePath));
}

class GrammarMapBlock extends MarkdownRenderChild {
  private root!: HTMLElement;
  private ready = false;
  private disposed = false;
  private memory: RouteMemory | null = null;
  private source: string;
  private mistakesOpen = false;
  // The error tag whose redo is open under its group (one at a time) and
  // the mounted practice. The host element is kept across re-renders so a
  // redraw never throws away the round being played.
  private redoTag: ErrorTag | null = null;
  private redo: PlayerHandle | null = null;
  private redoHost: HTMLElement | null = null;
  private goalPage: GoalPage | null = null;

  constructor(
    containerEl: HTMLElement,
    private deps: GrammarMapDeps,
    source: string,
    private sourcePath: string
  ) {
    super(containerEl);
    this.source = source;
  }

  private get store() {
    return this.deps.memory ?? localMemory;
  }

  // Read on every render, so a second vocab-grammar block in the same note
  // (or a re-render) shares the same memory.
  private loadMemory(): RouteMemory {
    return (
      parseRouteMemory(this.store.load(memoryKey(this.sourcePath))) ??
      this.memory ??
      initialMemory(parseMapParams(this.source), (id) => topicById(id)?.difficulty ?? 1)
    );
  }

  private saveMemory(m: RouteMemory): void {
    this.memory = m;
    this.store.save(memoryKey(this.sourcePath), JSON.stringify(m));
    this.render();
  }

  onload(): void {
    this.containerEl.empty();
    this.root = this.containerEl.createDiv({ cls: ["vt", "vt-learn", "vt-gr", "vt-gr-map"] });
    guardReadingClicks(this, this.root);
    this.root.createDiv({ cls: "vt-learn-loading", text: t("grammar.map.loading") });

    const { events } = this.deps.grammar;
    // While a redo is open its own answers fire these events; redrawing the
    // map under it would jump the page, so it waits (closing the redo
    // redraws).
    const refresh = () => {
      if (!this.redoTag) this.render();
    };
    this.register(events.on("attempt:add", refresh));
    this.register(events.on("progress:upsert", refresh));
    this.register(events.on("question:upsert", refresh));
    this.register(events.on("grammar:reloaded", refresh));
    if (this.deps.api) this.register(this.deps.api.events.on("pool:change", refresh));
    if (this.deps.recent) this.register(this.deps.recent.onChange(refresh));
    if (this.deps.goals) {
      this.goalPage = new GoalPage(this.deps.goals.page);
      this.register(this.deps.goals.onChange(refresh));
    }
    this.register(() => {
      this.disposed = true;
      this.closeRedo();
    });

    const recent = this.deps.recent;
    void Promise.all([this.deps.grammar.ensureLoaded(), recent?.ensureLoaded()]).then(() => {
      this.ready = true;
      this.render();
      // 有新練習才重寫: refresh() itself decides whether to call the AI.
      if (recent) void recent.note.refresh().finally(refresh);
    });
  }

  private open(topicId: string): void {
    Promise.resolve(this.deps.openTopic(topicId)).catch((e: unknown) => {
      new Notice(t("grammar.map.openFailed", { msg: e instanceof Error ? e.message : String(e) }));
    });
  }

  // Practice `f` in the hub; not wired: the first topic's page.
  private practiceFilter(f: GrammarFilter, fallbackTopic: string | undefined): void {
    const { setGrammarFilter, openPractice } = this.deps;
    if (setGrammarFilter && openPractice) {
      setGrammarFilter(f);
      openPractice("grammar");
    } else if (fallbackTopic) this.open(fallbackTopic);
  }

  private render(): void {
    if (this.disposed || !this.ready) return;
    const { grammar } = this.deps;
    const now = this.deps.now?.() ?? new Date();
    const statuses = topicStatuses(GRAMMAR_TOPICS, grammar.attempts(), (id) => grammar.progress(id), now);
    const statusOf = (id: string): GrammarTopicStatus => statuses.get(id) ?? "new";
    let memory = this.loadMemory();
    const focus = this.deps.goals?.takeFocus();
    if (focus) {
      memory = { ...memory, tab: "goals", goal: focus };
      this.memory = memory;
      this.store.save(memoryKey(this.sourcePath), JSON.stringify(memory));
    }

    this.redoHost?.detach();
    this.root.empty();

    const head = this.root.createDiv({ cls: "vt-gr-head" });
    head.createDiv({ cls: "vt-gr-title", text: t("grammar.map.title") });
    const onGoals = !!this.goalPage && memory.tab === "goals";
    if (this.goalPage) {
      const tabs = head.createDiv({ cls: "vt-gr-tabs", attr: { role: "tablist" } });
      const tab = (key: "skills" | "goals", label: string) => {
        const on = (key === "goals") === onGoals;
        const b = tabs.createEl("button", { cls: "vt-gr-tab", text: label, attr: { type: "button", role: "tab", "aria-selected": String(on) } });
        b.addEventListener("click", () => {
          if (!on) this.saveMemory({ ...memory, tab: key });
        });
      };
      tab("skills", t("grammar.map.tab.skills"));
      tab("goals", t("grammar.map.tab.goals"));
    }
    if (onGoals && this.goalPage) {
      this.goalPage.render(
        this.root,
        memory.goal,
        (id) => this.saveMemory({ ...this.loadMemory(), tab: "goals", goal: id }),
        () => this.render()
      );
      return;
    }

    if (this.deps.recent) {
      const sessions = recentSessions(this.deps.recent.events());
      this.renderBuddy(sessions);
      this.renderRecent(sessions, memory, statusOf, now);
    }
    this.renderRoutes(memory, statusOf);
    this.renderMistakes();
  }

  // ── Buddy 的話 ──────────────────────────────────────────────

  private renderBuddy(sessions: PracticeSession[]): void {
    const recent = this.deps.recent!;
    if (!sessions.length) return;
    const note = recent.note.note();
    if (!recent.aiReady() && !note) {
      this.root.createDiv({ cls: "vt-gr-note", text: t("grammar.map.buddy.aiOff") });
      return;
    }
    const busy = recent.note.isBusy();
    const failed = recent.note.failed();
    if (!note && !busy) {
      if (failed) this.root.createDiv({ cls: "vt-gr-note", text: t("grammar.map.buddy.failed") });
      return;
    }
    const box = this.root.createDiv({ cls: "vt-gr-buddy" });
    box.createSpan({ cls: "vt-gr-buddy-av", text: "✦", attr: { "aria-hidden": "true" } });
    const tx = box.createDiv({ cls: "vt-gr-buddy-tx" });
    tx.createDiv({ cls: "vt-gr-buddy-name", text: t("grammar.map.buddy.name") });
    tx.createEl("p", { text: note?.text ?? t("grammar.map.buddy.writing") });
    const foot = [t("grammar.map.buddy.foot")];
    if (busy && note) foot.push(t("grammar.map.buddy.rewriting"));
    else if (failed) foot.push(t("grammar.map.buddy.failed"));
    tx.createDiv({ cls: "vt-gr-small", text: foot.join(" · ") });
  }

  // ── 最近練習 ────────────────────────────────────────────────

  private renderRecent(sessions: PracticeSession[], memory: RouteMemory, statusOf: (id: string) => GrammarTopicStatus, now: Date): void {
    if (!sessions.length) {
      this.root.createDiv({ cls: "vt-gr-note", text: t("grammar.map.recent.none") });
      return;
    }
    const open = memory.recentOpen;
    const tot = sessionTotals(sessions);
    const box = this.root.createDiv({ cls: ["vt-gr-recent", open ? "is-open" : "is-folded"] });
    const h = box.createEl("button", { cls: "vt-gr-recent-head", attr: { type: "button", "aria-expanded": String(open) } });
    h.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
    h.createEl("b", { text: t("grammar.map.recent.title") });
    h.createSpan({
      cls: "vt-gr-small",
      text: t("grammar.map.recent.summary", { n: sessions.length, q: tot.answered, c: tot.correct }),
    });
    h.addEventListener("click", () => this.saveMemory({ ...memory, recentOpen: !open }));
    if (!open) return;

    const list = box.createDiv({ cls: "vt-gr-recent-list" });
    for (const s of sessions) {
      const row = list.createDiv({ cls: "vt-gr-recent-row" });
      row.createSpan({ cls: "vt-gr-recent-when", text: sessionWhen(s.end, now) });
      const items = row.createSpan({ cls: "vt-gr-recent-items" });
      for (const it of s.topics) {
        const topic = topicById(it.topicId);
        if (!topic) continue;
        const b = items.createEl("button", { cls: "vt-gr-recent-item", attr: { type: "button" } });
        b.createSpan({ cls: ["vt-gr-dot", `is-${statusOf(topic.id)}`], attr: { "aria-hidden": "true" } });
        b.createSpan({ text: topic.title });
        b.createSpan({ cls: "vt-gr-small", text: `${it.correct}/${it.answered}` });
        b.addEventListener("click", () => this.open(topic.id));
      }
      row.createSpan({ cls: "vt-gr-recent-n", text: t("grammar.map.recent.count", { n: s.answered }) });
    }

    const btns = box.createDiv({ cls: "vt-gr-btn-row" });
    const lastIds = sessions[0].topics.map((x) => x.topicId);
    learnButton(btns, {
      label: t("grammar.map.recent.continue"),
      icon: "play",
      cta: true,
      onClick: () => this.practiceFilter(filterForTopics(lastIds), lastIds[0]),
    });
    const { grammar } = this.deps;
    const due = dueTopics(GRAMMAR_TOPICS, (id) => grammar.progress(id), now);
    if (due.length) {
      learnButton(btns, {
        label: t("grammar.map.recent.review", { n: due.length }),
        icon: "repeat",
        onClick: () => this.practiceFilter(filterForTopics(due.map((x) => x.id)), due[0].id),
      });
    }
  }

  // ── 11 條能力路線 ────────────────────────────────────────────

  private renderRoutes(memory: RouteMemory, statusOf: (id: string) => GrammarTopicStatus): void {
    const cards = routeCards(statusOf, this.deps.level());
    const gh = this.root.createDiv({ cls: "vt-gr-routes-head" });
    gh.createSpan({ text: t("grammar.map.routes", { n: cards.length }) });
    const links = gh.createSpan();
    const link = (label: string, onClick: () => void) => {
      const b = links.createEl("button", { cls: "vt-gr-link", text: label, attr: { type: "button" } });
      b.addEventListener("click", onClick);
    };
    link(t("grammar.map.expandAll"), () => this.saveMemory({ ...memory, open: cards.map((c) => c.route.id) }));
    links.createSpan({ text: " · " });
    link(t("grammar.map.collapseAll"), () => this.saveMemory({ ...memory, open: [] }));

    const grid = this.root.createDiv({ cls: "vt-gr-routes" });
    for (const card of cards) this.renderCard(grid, card, memory, statusOf);
    this.root.createDiv({ cls: "vt-gr-small", text: t("grammar.map.remembered") });
  }

  private renderCard(grid: HTMLElement, card: RouteCardView, memory: RouteMemory, statusOf: (id: string) => GrammarTopicStatus): void {
    const { route } = card;
    const isOpen = memory.open.includes(route.id);
    const el = grid.createDiv({ cls: ["vt-gr-route", isOpen ? "is-open" : "is-folded"] });
    const h = el.createEl("button", { cls: "vt-gr-route-head", attr: { type: "button", "aria-expanded": String(isOpen) } });
    const top = h.createSpan({ cls: "vt-gr-route-top" });
    top.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
    top.createSpan({ cls: "vt-gr-route-name", text: route.title });
    progressRing(top, card.mastered, card.practised, card.total);
    h.createSpan({ cls: "vt-gr-route-can", text: route.canDo });
    h.addEventListener("click", () => {
      const open = isOpen ? memory.open.filter((id) => id !== route.id) : [...memory.open, route.id];
      this.saveMemory({ ...memory, open });
    });
    if (!isOpen) return;

    const body = el.createDiv({ cls: "vt-gr-route-body" });
    const si = shownStage(card, memory);
    const steps = body.createDiv({ cls: "vt-gr-steps", attr: { role: "group", "aria-label": t("grammar.map.steps") } });
    route.stages.forEach((stage, i) => {
      const st = card.states[i];
      const b = steps.createEl("button", {
        cls: ["vt-gr-step", st === "full" ? "is-done" : st === "part" ? "is-part" : "is-none"],
        attr: { type: "button", "aria-pressed": String(i === si), title: `${stageMark(i)} ${stage.title}` },
      });
      b.createSpan({ cls: "vt-gr-step-c", text: st === "full" ? "✓" : String(i + 1) });
      b.createSpan({ cls: "vt-gr-step-l", text: stage.title });
      b.addEventListener("click", () => this.saveMemory({ ...memory, stage: { ...memory.stage, [route.id]: i } }));
    });

    const stage = route.stages[si];
    const panel = body.createDiv({ cls: "vt-gr-stage-panel" });
    const name = panel.createDiv({ cls: "vt-gr-small" });
    name.createSpan({ text: `${stageMark(si)} ${stage.title}` });
    if (si === card.recommended) name.createSpan({ cls: "vt-gr-badge", text: t("grammar.map.recommended") });
    panel.createDiv({ cls: "vt-gr-stage-can", text: t("grammar.map.canDo", { text: stage.canDo }) });
    for (const ex of stage.examples) panel.createDiv({ cls: "vt-gr-stage-ex", text: ex });
    if (stage.tryIt) panel.createDiv({ cls: "vt-gr-small", text: t("grammar.map.tryIt", { text: stage.tryIt }) });
    const chips = panel.createDiv({ cls: "vt-gr-topic-chips" });
    const topics = stageTopics(stage);
    for (const topic of topics) {
      const status = statusOf(topic.id);
      const c = chips.createEl("button", {
        cls: "vt-gr-topic-chip",
        attr: { type: "button", title: `${topic.pattern} · ${statusLabel(status)}` },
      });
      c.createSpan({ cls: ["vt-gr-dot", `is-${status}`], attr: { "aria-hidden": "true" } });
      c.createSpan({ text: topic.title });
      const diff = t("grammar.topic.difficulty", { n: topic.difficulty });
      c.createSpan({ cls: "vt-gr-diff", text: difficultyDots(topic.difficulty), attr: { "aria-label": diff } });
      c.addEventListener("click", () => this.open(topic.id));
    }
    const row = panel.createDiv({ cls: "vt-gr-btn-row" });
    learnButton(row, {
      label: t("grammar.map.practiceStage"),
      icon: "play",
      cta: true,
      onClick: () => this.practiceFilter(stageFilter(route.id, si), topics[0]?.id),
    });
    row.createSpan({ cls: "vt-gr-small", text: t("grammar.map.practiceStageHint") });
  }

  private renderMistakes(): void {
    const { api } = this.deps;
    if (!api) return;
    const entries = groupMistakes(api.mistakeQuestions());
    // The group being redone stays on screen even after its last mistake
    // was fixed, so the round (and its summary) isn't pulled out from under
    // the learner.
    if (this.redoTag && !entries.some((e) => e.errorTag === this.redoTag)) {
      entries.push({ errorTag: this.redoTag, label: errorTagLabel(this.redoTag), questions: [], topicId: "" });
    }
    const total = mistakeCount(entries);
    const box = this.root.createDiv({ cls: "vt-gr-mistakes" });
    const toggle = box.createEl("button", { cls: "vt-gr-mistakes-toggle", attr: { type: "button" } });
    toggle.setAttr("aria-expanded", String(this.mistakesOpen));
    toggle.createSpan({ text: t("grammar.map.mistakes", { n: total }) });
    const chevron = toggle.createSpan({ cls: "vt-gr-chevron", text: "›", attr: { "aria-hidden": "true" } });
    chevron.toggleClass("is-open", this.mistakesOpen);
    toggle.addEventListener("click", () => {
      this.mistakesOpen = !this.mistakesOpen;
      if (!this.mistakesOpen) this.closeRedo();
      this.render();
    });
    if (!this.mistakesOpen) return;

    const body = box.createDiv({ cls: "vt-gr-mistakes-body" });
    if (!entries.length) body.createDiv({ cls: "vt-gr-empty", text: t("grammar.map.mistakes.empty") });
    for (const e of entries) {
      const group = body.createDiv({ cls: "vt-gr-mistake-group" });
      const row = group.createDiv({ cls: "vt-gr-mistake" });
      const text = row.createDiv({ cls: "vt-gr-mistake-text" });
      text.createSpan({ cls: "vt-gr-mistake-tag", text: e.label });
      text.createSpan({ cls: "vt-gr-mistake-count", text: t("grammar.map.mistakes.count", { n: e.questions.length }) });
      const topic = topicById(e.topicId);
      if (topic) text.createSpan({ cls: "vt-gr-mistake-topic", text: topic.title });
      const isOpen = this.redoTag === e.errorTag;
      row.toggleClass("is-open", isOpen);
      // 重做這組 plays the group right here with the scenario player (any
      // topic, one group at a time); again to fold it. Without a player:
      // the group's biggest topic page.
      learnButton(row, {
        label: t(isOpen ? "grammar.map.mistakes.collapse" : "grammar.map.mistakes.redo"),
        icon: isOpen ? "chevron-up" : "rotate-ccw",
        ghost: true,
        onClick: () => (this.deps.mountPlayer ? this.toggleRedo(e.errorTag) : this.open(e.topicId)),
      });
      if (isOpen && this.redoHost) group.appendChild(this.redoHost);
    }
  }

  private toggleRedo(tag: ErrorTag): void {
    const wasOpen = this.redoTag === tag;
    this.closeRedo();
    const { api, mountPlayer } = this.deps;
    if (!wasOpen && api && mountPlayer) {
      this.redoTag = tag;
      this.redoHost = createDiv({ cls: "vt-gr-redo" });
      this.redo = mountMistakeRedo(this.redoHost, { api, mountPlayer, owner: this, errorTag: tag });
    }
    this.render();
  }

  private closeRedo(): void {
    this.redo?.unload();
    this.redoHost?.detach();
    this.redo = null;
    this.redoHost = null;
    this.redoTag = null;
  }
}

