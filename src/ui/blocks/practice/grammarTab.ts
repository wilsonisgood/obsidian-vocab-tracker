import type { Component } from "obsidian";
import { t } from "../../../core/i18n";
import { GRAMMAR_TOPICS } from "../../../core/grammar/catalog";
import { dueTopics } from "../../../core/grammar/progress";
import type { GrammarProgress, GrammarSighting, GrammarTopicStatus } from "../../../core/model/grammar";
import { topicById } from "../../../core/grammar/catalog";
import type { CefrLevel } from "../../../core/model/settings";
import type { AiStatus } from "../../../services/ai/AiService";
import {
  parseGrammarFilter,
  type GrammarFilter,
  type GrammarPracticeApi,
  type GrammarQuestionLike,
} from "../../grammar/practiceTypes";
import { learnButton } from "../learnUi";
import { mistakeLine } from "./mistakesPanelModel";
import { renderFilterBar } from "./filterBar";
import type { FilterGroup } from "./filterBarModel";
import {
  filterToValue,
  grammarGroups,
  grammarQuickPicks,
  grammarSummary,
  groupMistakes,
  mistakeCount,
  recentSightingTopics,
  REFILL_THRESHOLD,
  toPlayerQuestion,
  valueToFilter,
  type MistakeGroupView,
} from "./grammarTabModel";
import type { PlayerHandle, PlayerOptions, PlayerQuestion } from "./playerTypes";
import { RefillController } from "./refillGuardModel";
import { renderRefillError } from "./refillUi";
import type { PracticeTabDef } from "./types";

// 文法 tab of the practice hub (第十六波 H): the shared filter bar (階段 /
// 主題 + quick picks), the scenario player over the pool G keeps, and a
// folded 錯題區 below whose groups are redone in place with the same player.

export type MountPlayer = (el: HTMLElement, opts: PlayerOptions, owner: Component) => PlayerHandle;

export interface GrammarTabDeps {
  // QuestionService (G).
  api: GrammarPracticeApi;
  // P's mountScenarioPlayer.
  mountPlayer: MountPlayer;
  // Resolves when GrammarStore and LearnerStore have loaded.
  ready(): Promise<void>;
  // LearnerProfile.level.
  level(): CefrLevel | "";
  // grammarSightings(plugin.threads.paragraphThreads()).
  sightings(): GrammarSighting[];
  // GrammarStore.progress.
  progress(topicId: string): GrammarProgress | undefined;
  // weakFocuses(learner.learnEvents(), { track: "grammar", ... }) → topic ids.
  weakTopicIds(): string[];
  aiStatus(): AiStatus;
  // 規劃書 17 M2 「練還缺的」: a goal's practice (its own pool lane and the
  // topics it still needs). Without it a goal filter is ignored.
  goalPractice?(goalId: string): GoalPractice | undefined;
  now?(): Date;
}

export interface GoalPractice {
  goalId: string;
  title: string;
  // QuestionService on the goal's lane, with the goal as sceneHint.
  api: GrammarPracticeApi;
  // Grammar topic ids of the goal not mastered yet (live), and all of them.
  missing(): string[];
  all(): string[];
  status(topicId: string): GrammarTopicStatus;
  objectives(topicId: string): { stable: number; total: number };
  // Back to the goal page.
  back(): void;
}

export function grammarTab(deps: GrammarTabDeps): PracticeTabDef {
  return {
    id: "grammar",
    label: t("practice.grammar.label"),
    order: 1,
    mount(el, ctx) {
      el.addClass("vt-pr-grammar");
      let alive = true;
      ctx.component.register(() => (alive = false));
      const mountView = () => {
        if (!alive) return;
        el.empty();
        new GrammarTabView(el, deps, ctx.filters, ctx.component, mountView).start();
      };
      void deps.ready().then(mountView);
    },
  };
}

class GrammarTabView {
  private filter: GrammarFilter;
  private ctl!: RefillController;
  private player!: PlayerHandle;
  private noteEl!: HTMLElement;
  private mistakeCountEl!: HTMLElement;
  private sweeping = false;
  private alive = true;
  private byId = new Map<string, GrammarQuestionLike>();
  // Goal mode (規劃書 17 §2.12): the goal being practised, this round's
  // answers and the statuses when the round started.
  private goal: GoalPractice | null = null;
  private round: { topicId: string; correct: boolean }[] = [];
  private roundStart = new Map<string, GrammarTopicStatus>();
  private summaryEl: HTMLElement | null = null;
  // A view for the tab's whole content; dropped when the goal ends.
  private disposers: (() => void)[] = [];

  constructor(
    private el: HTMLElement,
    private deps: GrammarTabDeps,
    private filters: { get(t: "grammar"): unknown; set(t: "grammar", v: unknown): void },
    private owner: Component,
    private remount: () => void
  ) {
    this.filter = parseGrammarFilter(filters.get("grammar"));
    if (this.filter.goal) this.goal = deps.goalPractice?.(this.filter.goal) ?? null;
  }

  private get api(): GrammarPracticeApi {
    return this.goal?.api ?? this.deps.api;
  }

  // What the pool is filled for: the goal's missing topics in goal mode.
  private effectiveFilter(): GrammarFilter {
    if (!this.goal) return this.filter;
    // Everything mastered: keep reviewing the goal's own topics (never the
    // learner's general starting band an empty topic list would mean).
    const missing = this.goal.missing();
    return { stages: [], topics: missing.length ? missing : this.goal.all() };
  }

  start(): void {
    const api = this.api;
    this.ctl = new RefillController({
      poolSize: () => api.poolQuestions().length,
      threshold: REFILL_THRESHOLD,
      run: (signal) => this.refill(signal),
    });
    this.owner.register(() => this.dispose());

    const barEl = this.el.createDiv();
    if (this.goal) {
      const goal = this.goal;
      this.renderGoalBar(barEl, goal);
      // The chips' status dots follow each answer.
      this.disposers.push(api.events.on("pool:change", () => this.renderGoalBar(barEl, goal)));
    } else this.renderBar(barEl);
    this.summaryEl = this.el.createDiv({ cls: "vt-pr-goal-summary" });
    this.noteEl = this.el.createDiv({ cls: "vt-pr-grammar-note" });
    const playerEl = this.el.createDiv({ cls: "vt-pr-grammar-player" });

    this.player = this.deps.mountPlayer(
      playerEl,
      {
        questions: () => this.questions(),
        emptyText: () => this.emptyText(),
        emptyAction: () => this.emptyAction(),
        callbacks: {
          onAnswer: (a) => {
            const q = this.byId.get(a.question.id);
            if (q && this.goal) this.noteRoundAnswer(this.goal, q.topicId, a.correct);
            if (q) api.answer(q, a.optionId, a.correct, { hinted: a.hinted, fromMistakes: false, ms: a.ms, qtype: a.question.kind });
            this.ctl.afterAction();
          },
          onEmpty: () => {
            if (this.goal && this.round.length) this.showRoundSummary(this.goal);
          },
          onSkip: (pq) => {
            const q = this.byId.get(pq.id);
            if (q) api.skip(q);
            this.ctl.afterAction();
          },
        },
      },
      this.owner
    );

    this.renderMistakes(this.el.createDiv({ cls: "vt-pr-mistakes" }));

    this.disposers.push(
      api.events.on("pool:change", () => {
        this.sweep();
        this.player.refresh();
        this.updateMistakeCount();
      }),
      api.events.on("refill:start", () => this.player.refresh()),
      api.events.on("refill:end", ({ error }) => {
        this.showError(error);
        this.player.refresh();
      })
    );

    api.applyFilter(this.effectiveFilter());
    this.sweep();
    this.player.refresh();
    // An empty pool waits for 「開始出題」; a part-filled one tops up.
    this.ctl.mount();
  }

  // ── Filter ─────────────────────────────────────────────────────

  private renderBar(barEl: HTMLElement): void {
    const { deps } = this;
    const now = deps.now?.() ?? new Date();
    const level = deps.level();
    const groups: FilterGroup[] = grammarGroups(this.filter, level);
    const quick = grammarQuickPicks(
      {
        weekTopics: recentSightingTopics(deps.sightings(), now),
        dueTopics: dueTopics(GRAMMAR_TOPICS, (id) => deps.progress(id), now).map((t) => t.id),
        weakTopics: deps.weakTopicIds(),
      },
      level
    );
    const bar = renderFilterBar(barEl, {
      groups,
      groupsFor: (v) => grammarGroups(valueToFilter(v, level), level),
      quick,
      value: filterToValue(this.filter),
      summary: (v) => grammarSummary(valueToFilter(v, level), level),
      onChange: (v) => {
        this.filter = valueToFilter(v, level);
        this.filters.set("grammar", this.filter);
        // The topic chips follow the stage: swap the groups in place and
        // redraw with the pruned value.
        groups.splice(0, groups.length, ...grammarGroups(this.filter, level));
        bar.update(filterToValue(this.filter));
        this.clearError();
        this.api.applyFilter(this.filter);
        this.sweep();
        this.player.refresh();
        this.ctl.filterChanged();
      },
    });
  }

  private dispose(): void {
    this.alive = false;
    this.ctl?.dispose();
    for (const off of this.disposers.splice(0)) off();
    this.player?.unload();
  }

  // ── Goal mode (規劃書 17 §2.12) ────────────────────────────────

  // 「‹ 回到目標 目標：寫過去的工作經歷 · 只出還沒掌握的 3 個主題」 and the
  // topics' status chips; 「一般練習」 drops the goal and remounts the tab.
  private renderGoalBar(el: HTMLElement, goal: GoalPractice): void {
    el.empty();
    el.addClass("vt-pr-goal-bar");
    const row = el.createDiv({ cls: "vt-pr-goal-row" });
    const back = row.createEl("button", { cls: "vt-pr-goal-back", text: t("goal.practice.back"), attr: { type: "button" } });
    back.addEventListener("click", () => this.leaveGoal(true));
    const missing = goal.missing();
    row.createSpan({
      cls: "vt-pr-goal-text",
      text: t("goal.practice.bar", { title: goal.title, n: missing.length }),
    });
    const normal = row.createEl("button", { cls: "vt-pr-goal-normal", text: t("goal.practice.normal"), attr: { type: "button" } });
    normal.addEventListener("click", () => this.leaveGoal(false));
    const chips = el.createDiv({ cls: "vt-pr-goal-chips" });
    for (const id of goal.all()) {
      const topic = topicById(id);
      if (!topic) continue;
      const st = goal.status(id);
      const c = chips.createSpan({ cls: ["vt-pr-goal-chip", `is-${st}`] });
      c.createSpan({ cls: ["vt-gr-dot", `is-${st}`], attr: { "aria-hidden": "true" } });
      c.createSpan({ text: topic.title });
    }
  }

  private leaveGoal(back: boolean): void {
    const goal = this.goal;
    const { goal: _g, ...rest } = this.filter;
    void _g;
    this.filters.set("grammar", rest);
    if (back && goal) goal.back();
    this.dispose();
    this.remount();
  }

  private noteRoundAnswer(goal: GoalPractice, topicId: string, correct: boolean): void {
    if (!this.round.length) {
      this.roundStart = new Map(goal.all().map((id) => [id, goal.status(id)]));
      this.summaryEl?.empty();
    }
    this.round.push({ topicId, correct });
  }

  // 一輪做完 (§2.12 #4): per topic — right this round, 重點 x/y 已穩 and the
  // status change; the mastery bar; 回到目標 / 再來一輪.
  private showRoundSummary(goal: GoalPractice): void {
    const box = this.summaryEl;
    if (!box) return;
    box.empty();
    const right = this.round.filter((r) => r.correct).length;
    box.createDiv({ cls: "vt-pr-goal-sum-title", text: t("goal.practice.roundDone", { right, total: this.round.length }) });
    const list = box.createDiv({ cls: "vt-pr-goal-sum-list" });
    const order = [...new Set(this.round.map((r) => r.topicId))];
    for (const id of order) {
      const topic = topicById(id);
      if (!topic) continue;
      const mine = this.round.filter((r) => r.topicId === id);
      const before = this.roundStart.get(id) ?? "new";
      const after = goal.status(id);
      const obj = goal.objectives(id);
      const row = list.createDiv({ cls: "vt-pr-goal-sum-row" });
      row.createSpan({ cls: ["vt-gr-dot", `is-${after}`], attr: { "aria-hidden": "true" } });
      row.createSpan({ cls: "vt-pr-goal-sum-name", text: topic.title });
      row.createSpan({ cls: "vt-pr-goal-sum-n", text: t("goal.practice.topicRight", { right: mine.filter((r) => r.correct).length, total: mine.length }) });
      row.createSpan({ cls: "vt-pr-goal-sum-n", text: t("goal.practice.objectives", { stable: obj.stable, total: obj.total }) });
      const change = before === after ? t(`goal.status.${after}`) : `${t(`goal.status.${before}`)} → ${after === "mastered" ? "✓ " : ""}${t(`goal.status.${after}`)}`;
      row.createSpan({ cls: ["vt-pr-goal-sum-change", before !== after ? "is-changed" : "is-same"], text: change });
    }
    box.createDiv({ cls: "vt-pr-goal-sum-note", text: t("goal.practice.bar.rule") });
    const btns = box.createDiv({ cls: "vt-pr-goal-sum-btns" });
    const all = goal.all();
    const have = all.length - goal.missing().length;
    learnButton(btns, { label: t("goal.practice.backWith", { n: have, m: all.length }), icon: "arrow-left", onClick: () => this.leaveGoal(true) });
    if (goal.missing().length) {
      learnButton(btns, {
        label: t("goal.practice.again"),
        icon: "rotate-ccw",
        cta: true,
        onClick: () => {
          this.round = [];
          box.empty();
          this.api.applyFilter(this.effectiveFilter());
          this.ctl.manual();
        },
      });
    }
  }

  // ── Pool ───────────────────────────────────────────────────────

  private questions(): PlayerQuestion[] {
    const out: PlayerQuestion[] = [];
    this.byId.clear();
    for (const q of this.api.poolQuestions()) {
      const pq = toPlayerQuestion(q);
      if (!pq) continue;
      this.byId.set(q.id, q);
      out.push(pq);
    }
    return out;
  }

  // Questions the player can't show (blank / rewrite / translate) are
  // skipped so they leave the pool (fixed decision 1).
  private sweep(): void {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const bad = this.api.poolQuestions().filter((q) => !toPlayerQuestion(q));
      for (const q of bad) this.api.skip(q);
    } finally {
      this.sweeping = false;
    }
  }

  private refill(signal: AbortSignal): void {
    const api = this.api;
    if (!this.alive || api.isRefilling()) return;
    api.refill(this.effectiveFilter(), { signal }).catch((e: unknown) => this.showError(e));
  }

  private canStart(): boolean {
    return (
      this.alive &&
      !this.ctl.paused &&
      !this.api.isRefilling() &&
      this.deps.aiStatus() === "ready" &&
      this.api.poolQuestions().length === 0
    );
  }

  private emptyAction(): { label: string; run(): void } | null {
    return this.canStart() ? { label: t("practice.start"), run: () => this.ctl.manual() } : null;
  }

  private emptyText(): string {
    if (this.api.isRefilling()) return t("practice.grammar.preparing");
    if (this.canStart()) return t("practice.startHint");
    const s = this.deps.aiStatus();
    if (s === "disabled") return t("practice.grammar.aiOff");
    if (s === "no_key") return t("practice.grammar.noKey");
    if (s === "offline") return t("practice.grammar.offline");
    return t("practice.grammar.none");
  }

  private showError(error: unknown): void {
    if (!this.alive) return;
    const failed = renderRefillError(this.noteEl, error, () => {
      this.clearError();
      this.ctl.manual();
    });
    this.ctl.ended(failed);
  }

  private clearError(): void {
    this.noteEl.empty();
  }

  // ── 錯題區 ─────────────────────────────────────────────────────

  private groups(): MistakeGroupView[] {
    return groupMistakes(this.api.mistakeQuestions());
  }

  private updateMistakeCount(): void {
    this.mistakeCountEl.setText(`${t("practice.grammar.mistakes")}（${mistakeCount(this.groups())}）`);
  }

  private renderMistakes(box: HTMLElement): void {
    let open = false;
    let redoTag: string | null = null;
    let redoHandle: PlayerHandle | null = null;
    const toggle = box.createEl("button", { cls: "vt-pr-mistakes-toggle", attr: { type: "button", "aria-expanded": "false" } });
    this.mistakeCountEl = toggle.createSpan();
    const chevron = toggle.createSpan({ cls: "vt-pr-chevron", text: "›", attr: { "aria-hidden": "true" } });
    const body = box.createDiv({ cls: "vt-pr-mistakes-body" });
    this.updateMistakeCount();

    const draw = () => {
      redoHandle?.unload();
      redoHandle = null;
      toggle.setAttr("aria-expanded", String(open));
      chevron.toggleClass("is-open", open);
      body.empty();
      body.toggleClass("is-hidden", !open);
      if (!open) return;
      const groups = this.groups();
      if (groups.length === 0) body.createDiv({ cls: "vt-pr-empty", text: t("practice.grammar.mistakesEmpty") });
      for (const g of groups) {
        const group = body.createDiv({ cls: "vt-pr-mistake-group" });
        const row = group.createDiv({ cls: "vt-pr-mistake" });
        row.createSpan({ cls: "vt-pr-mistake-tag", text: g.label });
        row.createSpan({ cls: "vt-pr-mistake-count", text: t("practice.grammar.count", { n: g.questions.length }) });
        const list = group.createEl("ul", { cls: "vt-pr-mistake-list" });
        for (const q of g.questions) list.createEl("li", { cls: "vt-pr-mistake-item", text: mistakeLine(q.stem) });
        const isOpen = redoTag === g.errorTag;
        learnButton(row, {
          label: isOpen ? t("practice.grammar.fold") : t("practice.grammar.redo"),
          icon: isOpen ? "chevron-up" : "rotate-ccw",
          ghost: true,
          onClick: () => {
            redoTag = isOpen ? null : g.errorTag;
            draw();
          },
        });
        if (isOpen) {
          redoHandle = mountMistakeRedo(group.createDiv({ cls: "vt-pr-redo" }), {
            api: this.api,
            mountPlayer: this.deps.mountPlayer,
            owner: this.owner,
            errorTag: g.errorTag,
            onChange: () => this.updateMistakeCount(),
          });
        }
      }
    };
    toggle.addEventListener("click", () => {
      open = !open;
      if (!open) redoTag = null;
      draw();
    });
    draw();
  }
}

// ── In-place redo of one error-tag group (tab and grammar map) ───────

export interface MistakeRedoOptions {
  api: Pick<GrammarPracticeApi, "mistakeQuestions" | "answer" | "skip">;
  mountPlayer: MountPlayer;
  owner: Component;
  errorTag: string;
  // After each answer / skip / 👎 (the mistake count may have changed).
  onChange?(): void;
}

// The player over the open mistakes of one error tag. Answers go through
// `fromMistakes: true` (a right one resolves the mistake). What was answered
// or skipped here is not offered again this time, even if it stayed wrong.
export function mountMistakeRedo(host: HTMLElement, o: MistakeRedoOptions): PlayerHandle {
  const done = new Set<string>();
  const byId = new Map<string, GrammarQuestionLike>();
  return o.mountPlayer(
    host,
    {
      questions: () => {
        byId.clear();
        const out: PlayerQuestion[] = [];
        for (const q of o.api.mistakeQuestions()) {
          if (q.errorTag !== o.errorTag || done.has(q.id)) continue;
          const pq = toPlayerQuestion(q);
          if (!pq) continue;
          byId.set(q.id, q);
          out.push(pq);
        }
        return out;
      },
      emptyText: () => t("practice.grammar.redoDone"),
      callbacks: {
        onAnswer: (a) => {
          done.add(a.question.id);
          const q = byId.get(a.question.id);
          if (q) o.api.answer(q, a.optionId, a.correct, { hinted: a.hinted, fromMistakes: true, ms: a.ms, qtype: a.question.kind });
          o.onChange?.();
        },
        onSkip: (pq) => {
          done.add(pq.id);
          const q = byId.get(pq.id);
          if (q) o.api.skip(q);
          o.onChange?.();
        },
      },
    },
    o.owner
  );
}
