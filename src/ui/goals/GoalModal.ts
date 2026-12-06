import { Modal, Notice, type App } from "obsidian";
import { t, type I18nKey } from "../../core/i18n";
import { grammarSkills, type GoalRecord, type GrammarSkill, type SkillStatus } from "../../core/goals/model";
import type { GoalDraft } from "../../core/goals/parse";
import { PRESETS, presetGoalId } from "../../core/goals/presets";
import type { GoalService } from "../../services/goals/GoalService";
import { sameRouteTopics } from "./goalPageModel";

// 新增目標 (規劃書 17 §2.10), 調整內容 and the delete confirmation. On
// phones Obsidian's modal is styled as a bottom sheet (styles: .vt-goal-modal).

export interface GoalModalDeps {
  goals: Pick<GoalService, "list" | "get" | "createPreset" | "plan" | "cancelPlan" | "createFromDraft" | "aiReady" | "adjust">;
  topicTitle(topicId: string): string;
  topicStatus(topicId: string): SkillStatus;
  // Topic ids on the same route(s) as a topic (main + shared).
  routeTopics(topicId: string): string[];
}

// Ideas under the input box: real English tasks only (§2.10).
const IDEAS: I18nKey[] = ["goal.new.idea1", "goal.new.idea2", "goal.new.idea3"];
const PLAN_STEPS: I18nKey[] = ["goal.new.step1", "goal.new.step2", "goal.new.step3", "goal.new.step4"];
const STEP_MS = 2200;

type Step =
  | { kind: "pick" }
  | { kind: "planning"; n: number }
  | { kind: "preview"; draft: GoalDraft; excluded: Set<number> }
  | { kind: "reject"; reason: string }
  | { kind: "error"; message: string };

export class NewGoalModal extends Modal {
  private step: Step = { kind: "pick" };
  private text = "";
  private timer: number | null = null;
  private abort: AbortController | null = null;

  constructor(
    app: App,
    private deps: GoalModalDeps,
    private onCreated: (goalId: string) => void
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("vt-goal-modal");
    this.titleEl.setText(t("goal.new.title"));
    this.draw();
  }

  onClose(): void {
    this.stopTimer();
    if (this.abort) {
      this.abort.abort();
      this.deps.goals.cancelPlan();
    }
    this.contentEl.empty();
  }

  private stopTimer(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private go(step: Step): void {
    this.step = step;
    this.draw();
  }

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("vt", "vt-goal-new");
    const s = this.step;
    if (s.kind === "pick") this.drawPick(el);
    else if (s.kind === "planning") this.drawPlanning(el, s.n);
    else if (s.kind === "preview") this.drawPreview(el, s.draft, s.excluded);
    else if (s.kind === "reject") this.drawReject(el, s.reason);
    else this.drawError(el, s.message);
  }

  // ── Pick: free text + presets ─────────────────────────────────

  private drawPick(el: HTMLElement): void {
    const ai = this.deps.goals.aiReady();
    el.createEl("label", { cls: "vt-goal-new-label", text: t("goal.new.ask"), attr: { for: "vt-goal-input" } });
    const input = el.createEl("textarea", {
      cls: "vt-goal-new-input",
      attr: { id: "vt-goal-input", placeholder: t("goal.new.placeholder"), rows: "2" },
    });
    input.value = this.text;
    input.disabled = !ai;
    input.addEventListener("input", () => (this.text = input.value));
    if (ai) {
      const ideas = el.createDiv({ cls: "vt-goal-new-ideas" });
      ideas.createSpan({ text: t("goal.new.try") });
      for (const k of IDEAS) {
        const b = ideas.createEl("button", { cls: "vt-goal-idea", text: t(k), attr: { type: "button" } });
        b.addEventListener("click", () => {
          this.text = t(k);
          input.value = this.text;
          input.focus();
        });
      }
      const row = el.createDiv({ cls: "vt-gr-btn-row" });
      const go = row.createEl("button", { cls: "mod-cta", text: t("goal.new.plan"), attr: { type: "button" } });
      go.addEventListener("click", () => void this.plan());
      row.createSpan({ cls: "vt-gr-small", text: t("goal.new.planHint") });
    } else {
      el.createDiv({ cls: "vt-gr-note", text: t("goal.new.aiOff") });
    }

    el.createDiv({ cls: "vt-goal-new-or", text: t("goal.new.presets") });
    const grid = el.createDiv({ cls: "vt-goal-presets" });
    const have = new Set(this.deps.goals.list().map((g) => g.id));
    for (const p of PRESETS) {
      const added = have.has(presetGoalId(p.id));
      const m = p.topics.filter(([id]) => this.deps.topicStatus(id) === "mastered").length;
      const b = grid.createEl("button", { cls: ["vt-goal-preset", added ? "is-added" : ""], attr: { type: "button" } });
      b.createSpan({ cls: "vt-goal-preset-title", text: p.zh });
      b.createEl("small", { text: added ? t("goal.new.added") : t("goal.new.have", { m, n: p.topics.length }) });
      b.addEventListener("click", () => {
        const g = this.deps.goals.createPreset(p.id);
        if (!g) return;
        this.close();
        this.onCreated(g.id);
      });
    }
  }

  // ── Planning ──────────────────────────────────────────────────

  private async plan(): Promise<void> {
    const text = this.text.trim();
    if (!text) return;
    this.abort = new AbortController();
    this.go({ kind: "planning", n: 0 });
    this.timer = window.setInterval(() => {
      if (this.step.kind === "planning" && this.step.n < PLAN_STEPS.length - 1) this.go({ kind: "planning", n: this.step.n + 1 });
    }, STEP_MS);
    try {
      const r = await this.deps.goals.plan(text, this.abort.signal);
      this.stopTimer();
      if (this.abort?.signal.aborted) return;
      if ("reject" in r) this.go({ kind: "reject", reason: r.reject });
      else this.go({ kind: "preview", draft: r.ok, excluded: new Set() });
    } catch (e) {
      this.stopTimer();
      if (this.abort?.signal.aborted) return;
      this.go({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.abort = null;
    }
  }

  private drawPlanning(el: HTMLElement, n: number): void {
    el.createDiv({ cls: "vt-gr-small", text: `「${this.text.trim()}」` });
    const list = el.createDiv({ cls: "vt-goal-steps" });
    PLAN_STEPS.forEach((k, i) => {
      const row = list.createDiv({ cls: i < n ? "is-done" : i === n ? "is-now" : "" });
      row.createSpan({ cls: "vt-goal-step-ic", text: i < n ? "✓" : i === n ? "…" : "·" });
      row.createSpan({ text: t(k) });
    });
    const row = el.createDiv({ cls: "vt-gr-btn-row" });
    const cancel = row.createEl("button", { text: t("goal.new.cancel"), attr: { type: "button" } });
    cancel.addEventListener("click", () => {
      this.abort?.abort();
      this.deps.goals.cancelPlan();
      this.stopTimer();
      this.go({ kind: "pick" });
    });
  }

  // ── Preview ───────────────────────────────────────────────────

  private drawPreview(el: HTMLElement, draft: GoalDraft, excluded: Set<number>): void {
    const head = el.createDiv({ cls: "vt-goal-prev-title" });
    head.createEl("b", { text: draft.title.zh || this.text });
    if (draft.title.en) head.createSpan({ cls: "vt-gr-small", text: draft.title.en });

    if (draft.buddy) {
      const box = el.createDiv({ cls: "vt-gr-buddy" });
      box.createSpan({ cls: "vt-gr-buddy-av", text: "✦", attr: { "aria-hidden": "true" } });
      const tx = box.createDiv({ cls: "vt-gr-buddy-tx" });
      tx.createDiv({ cls: "vt-gr-buddy-name", text: t("grammar.map.buddy.name") });
      tx.createEl("p", { text: draft.buddy });
      if (draft.basis.length) tx.createDiv({ cls: "vt-gr-small", text: t("goal.buddy.basis", { list: draft.basis.join("、") }) });
    }

    const strengthen = draft.skills
      .map((s, i) => ({ s, i }))
      .filter((x): x is { s: GrammarSkill; i: number } => x.s.kind === "grammar" && x.s.level !== "base");
    const base = draft.skills.filter((s): s is GrammarSkill => s.kind === "grammar" && s.level === "base");
    el.createDiv({ cls: "vt-goal-grp", text: t("goal.mod.grammar.strengthen", { n: strengthen.length }) });
    for (const { s, i } of strengthen) {
      const row = el.createEl("label", { cls: "vt-goal-prev-row" });
      const cb = row.createEl("input", { attr: { type: "checkbox" } });
      cb.checked = !excluded.has(i);
      cb.addEventListener("change", () => {
        if (cb.checked) excluded.delete(i);
        else excluded.add(i);
        this.draw();
      });
      const tx = row.createDiv({ cls: "vt-goal-prev-tx" });
      const nm = tx.createDiv();
      nm.createSpan({ cls: "vt-goal-row-name", text: this.deps.topicTitle(s.topicId) });
      nm.createSpan({ cls: ["vt-goal-kind", `is-${s.level}`], text: t(s.level === "rich" ? "goal.kind.rich" : "goal.kind.precise") });
      nm.createSpan({ cls: "vt-gr-small", text: ` · ${t(`goal.status.${this.deps.topicStatus(s.topicId)}` as I18nKey)}` });
      if (s.why) tx.createDiv({ cls: "vt-gr-small", text: s.why });
      if (s.before && s.after) {
        const ba = tx.createDiv({ cls: "vt-goal-ba" });
        ba.createEl("s", { text: s.before });
        ba.createSpan({ text: `→ ${s.after}` });
      }
    }
    if (base.length) {
      el.createDiv({ cls: "vt-goal-grp", text: t("goal.new.base", { n: base.length }) });
      el.createDiv({ cls: "vt-gr-small", text: base.map((s) => this.deps.topicTitle(s.topicId)).join("、") });
    }
    const first = draft.sample.slice(0, 2).map((s) => s.en).join(" ");
    if (first) el.createDiv({ cls: "vt-goal-prev-sample", text: `${first} …` });
    const nVocab = draft.skills.filter((s) => s.kind === "vocab").length;
    if (nVocab) el.createDiv({ cls: "vt-gr-small", text: t("goal.new.vocabCount", { n: nVocab }) });

    const kept = strengthen.filter(({ i }) => !excluded.has(i)).length;
    const row = el.createDiv({ cls: "vt-gr-btn-row" });
    const ok = row.createEl("button", { cls: "mod-cta", text: t("goal.new.create"), attr: { type: "button" } });
    ok.disabled = kept < 1;
    ok.addEventListener("click", () => {
      const g = this.deps.goals.createFromDraft(this.text.trim(), draft, excluded);
      this.close();
      this.onCreated(g.id);
    });
    const again = row.createEl("button", { text: t("goal.new.replan"), attr: { type: "button" } });
    again.addEventListener("click", () => void this.plan());
    const edit = row.createEl("button", { text: t("goal.new.edit"), attr: { type: "button" } });
    edit.addEventListener("click", () => this.go({ kind: "pick" }));
  }

  private drawReject(el: HTMLElement, reason: string): void {
    el.createDiv({ cls: "vt-gr-small", text: `「${this.text.trim()}」` });
    const box = el.createDiv({ cls: "vt-goal-reject" });
    box.createEl("b", { text: t("goal.new.rejectTitle") });
    box.createSpan({ text: reason });
    box.createSpan({ cls: "vt-gr-small", text: t("goal.new.rejectHint") });
    const row = el.createDiv({ cls: "vt-gr-btn-row" });
    const edit = row.createEl("button", { cls: "mod-cta", text: t("goal.new.edit"), attr: { type: "button" } });
    edit.addEventListener("click", () => this.go({ kind: "pick" }));
  }

  private drawError(el: HTMLElement, message: string): void {
    el.createDiv({ cls: "vt-gr-note", text: t("goal.new.failed", { msg: message }) });
    const row = el.createDiv({ cls: "vt-gr-btn-row" });
    const again = row.createEl("button", { cls: "mod-cta", text: t("goal.new.retry"), attr: { type: "button" } });
    again.addEventListener("click", () => void this.plan());
    const edit = row.createEl("button", { text: t("goal.new.edit"), attr: { type: "button" } });
    edit.addEventListener("click", () => this.go({ kind: "pick" }));
  }
}

// 調整內容: untick skills, or add a topic from the same route (Round 1 Q5).
export class AdjustGoalModal extends Modal {
  private excluded: Set<number>;
  private added = new Set<string>();

  constructor(
    app: App,
    private deps: GoalModalDeps,
    private goal: GoalRecord
  ) {
    super(app);
    this.excluded = new Set(goal.skills.flatMap((s, i) => (s.excluded ? [i] : [])));
  }

  onOpen(): void {
    this.modalEl.addClass("vt-goal-modal");
    this.titleEl.setText(t("goal.adjust.title", { title: this.goal.title.zh || this.goal.text }));
    const el = this.contentEl;
    el.addClass("vt", "vt-goal-adjust");
    const check = (parent: HTMLElement, label: string, on: boolean, toggle: (v: boolean) => void) => {
      const row = parent.createEl("label", { cls: "vt-goal-adj-row" });
      const cb = row.createEl("input", { attr: { type: "checkbox" } });
      cb.checked = on;
      cb.addEventListener("change", () => toggle(cb.checked));
      row.createSpan({ text: label });
    };
    el.createDiv({ cls: "vt-goal-grp", text: t("goal.mod.grammar") });
    this.goal.skills.forEach((s, i) => {
      if (s.kind !== "grammar") return;
      check(el, this.deps.topicTitle(s.topicId), !this.excluded.has(i), (v) => (v ? this.excluded.delete(i) : this.excluded.add(i)));
    });
    const extra = sameRouteTopics(this.goal, (id) => this.deps.routeTopics(id));
    if (extra.length) {
      el.createDiv({ cls: "vt-goal-grp", text: t("goal.adjust.sameRoute") });
      const box = el.createDiv({ cls: "vt-goal-adj-extra" });
      for (const id of extra) check(box, this.deps.topicTitle(id), false, (v) => (v ? this.added.add(id) : this.added.delete(id)));
    }
    if (this.goal.skills.some((s) => s.kind === "vocab")) {
      el.createDiv({ cls: "vt-goal-grp", text: t("goal.mod.vocab") });
      this.goal.skills.forEach((s, i) => {
        if (s.kind !== "vocab") return;
        check(el, `${s.text} · ${s.zh}`, !this.excluded.has(i), (v) => (v ? this.excluded.delete(i) : this.excluded.add(i)));
      });
    }
    const row = el.createDiv({ cls: "vt-gr-btn-row" });
    const save = row.createEl("button", { cls: "mod-cta", text: t("goal.adjust.save"), attr: { type: "button" } });
    save.addEventListener("click", () => {
      const keep = grammarSkills({ skills: this.goal.skills.map((s, i) => (this.excluded.has(i) ? { ...s, excluded: true } : s)) }).length;
      if (keep + this.added.size === 0) {
        new Notice(t("goal.adjust.needOne"));
        return;
      }
      this.deps.goals.adjust(this.goal.id, this.excluded, [...this.added]);
      this.close();
    });
    const cancel = row.createEl("button", { text: t("goal.new.cancel"), attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class ConfirmGoalDeleteModal extends Modal {
  constructor(
    app: App,
    private goal: GoalRecord,
    private onYes: () => void
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("vt-goal-modal");
    this.titleEl.setText(t("goal.delete.title", { title: this.goal.title.zh || this.goal.text }));
    this.contentEl.createEl("p", { text: t("goal.delete.body") });
    const row = this.contentEl.createDiv({ cls: "vt-gr-btn-row" });
    const yes = row.createEl("button", { cls: "mod-warning", text: t("goal.delete.yes"), attr: { type: "button" } });
    yes.addEventListener("click", () => {
      this.onYes();
      this.close();
    });
    const no = row.createEl("button", { text: t("goal.new.cancel"), attr: { type: "button" } });
    no.addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// The command 「新增英文目標」: the modal, then the goal page.
export interface GoalModalHost {
  app: App;
  goalModalDeps(): GoalModalDeps;
  openGoal(goalId: string): Promise<void> | void;
}

export function openGoalModal(host: GoalModalHost): void {
  new NewGoalModal(host.app, host.goalModalDeps(), (id) => void host.openGoal(id)).open();
}
