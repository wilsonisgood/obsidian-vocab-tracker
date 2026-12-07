import { Menu } from "obsidian";
import { mountAdjustChat, type AdjustChatDeps } from "./adjustChat";
import { t, type I18nKey } from "../../core/i18n";
import type { GoalRecord } from "../../core/goals/model";
import { goalSummary, rangeText, skillColor, ROUND_SIZE, type GoalSummary } from "../../core/goals/progress";
import type { GoalProviders } from "../../core/goals/providers";
import type { StageFeedback } from "../../core/goals/model";
import type { StagePort, StageProviders } from "../../core/goals/stages";
import type { GoalService } from "../../services/goals/GoalService";
import { learnButton } from "../blocks/learnUi";
import { buildStageView, type GoalStagesView, type PracticeView, type StageView } from "./stageView";
import {
  goalUiKey,
  grammarRows,
  parseGoalUi,
  buddyText,
  pickGoal,
  planFailText,
  sampleSegments,
  vocabRows,
  type GoalModuleKey,
  type GoalUiMemory,
  type GrammarRowView,
  type VocabRowView,
} from "./goalPageModel";

// 我的目標 page (規劃書 17 §2.9, §8): Buddy 的話 → goal bar → title row →
// modules (範例成品, 文法, 單字與搭配) sharing one shell → action row. It
// depends on no grammar-map code: the map only mounts it in its tab.

export type GoalServicePort = Pick<
  GoalService,
  "list" | "get" | "addVocab" | "addAllVocab" | "isAdding" | "delete" | "replan" | "isPersonalizing" | "aiReady" | "isRecapping"
>;

export interface GoalPageDeps {
  goals: GoalServicePort;
  providers(): GoalProviders;
  // The origin of a vocab entry ("goal:<id>"…), for the row's 來源.
  originOf(entryId: string): string | undefined;
  openTopic(topicId: string): void;
  openWord(entryId: string): void;
  // 練還缺的: the practice hub's grammar tab on this goal.
  practice(goalId: string): void;
  // 複習這些單字: the vocab tab on this goal's words.
  reviewVocab(goalId: string): void;
  // 寫寫看 (M3): opens (or creates) the goal's writing note.
  write(goalId: string): void;
  // ＋ 新增目標 / 調整內容 / 刪除 confirmation (Obsidian modals).
  openNewGoal(onCreated: (goalId: string) => void): void;
  openAdjust(goal: GoalRecord): void;
  confirmDelete(goal: GoalRecord, onYes: () => void): void;
  // 規劃書 18 P1: stages, their progress, the placement, and 去練.
  stages: StagePort;
  stageProviders(): StageProviders;
  hasPlacement(): boolean;
  startPlacement(onDone: () => void): void;
  openPoly(senseIds: string[]): void;
  practiceStage(goalId: string): void;
  memory: { load(key: string): string | null; save(key: string, value: string): void };
  // 規劃書 18 P3: 跟 Buddy 改目標 under the stages; none = the box is not shown.
  adjustChat?: Pick<AdjustChatDeps, "ready" | "propose" | "apply">;
}

// i18n is added at integration (goal.recap.*).
const L = { recapping: "Buddy 正在寫這週的小結…" };

const SVG_NS = "http://www.w3.org/2000/svg";

function ring(parent: HTMLElement, m: number, n: number, label: string): void {
  const el = parent.createSpan({ cls: "vt-gr-ring", attr: { role: "img", "aria-label": label, title: label } });
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 36 36");
  svg.setAttribute("aria-hidden", "true");
  el.appendChild(svg);
  const c = 2 * Math.PI * 15.5;
  const circle = (cls: string, f: number) => {
    const x = document.createElementNS(SVG_NS, "circle");
    for (const [k, v] of Object.entries({ cx: "18", cy: "18", r: "15.5", class: cls })) x.setAttribute(k, v);
    if (f >= 0) x.setAttribute("stroke-dasharray", `${(c * f).toFixed(1)} ${c.toFixed(1)}`);
    svg.appendChild(x);
  };
  circle("vt-gr-ring-track", -1);
  if (n > 0 && m > 0) circle("vt-gr-ring-fill", Math.min(1, m / n));
  el.createSpan({ cls: "vt-gr-ring-text", text: `${m}/${n}`, attr: { "aria-hidden": "true" } });
}

const statusKey = (s: string) => `goal.status.${s}` as I18nKey;

export class GoalPage {
  // Rows opened this time the page is up (not remembered, §2.9).
  private openRows = new Set<string>();
  private replanning = false;
  // Stage UI state (not remembered): sections flipped from their default,
  // stages asking for 這週的量, goals being planned, one-line notices.
  private flipped = new Set<string>();
  private askFeedback = new Set<string>();
  private planning = new Set<string>();
  private notice = new Map<string, string>();

  constructor(private deps: GoalPageDeps) {}

  // `selected`: the goal the tab remembers; `onSelect` stores a new pick.
  render(root: HTMLElement, selected: string | undefined, onSelect: (goalId: string) => void, rerender: () => void): void {
    const goals = this.deps.goals.list();
    const id = pickGoal(
      goals.map((g) => g.id),
      selected
    );
    const goal = id ? this.deps.goals.get(id) : undefined;
    const page = root.createDiv({ cls: "vt-goal-page" });

    if (goal) this.renderBuddy(page, goal);
    this.renderBar(page, goals, goal?.id, onSelect);
    if (!goal) {
      page.createDiv({ cls: "vt-gr-note", text: t("goal.none") });
      return;
    }
    const providers = this.deps.providers();
    const sum = goalSummary(goal, providers);
    const mem = parseGoalUi(this.deps.memory.load(goalUiKey(goal.id)));
    const saveMem = (m: GoalUiMemory) => {
      this.deps.memory.save(goalUiKey(goal.id), JSON.stringify(m));
      rerender();
    };

    this.renderTitle(page, goal, sum, rerender);
    const sv = buildStageView(goal, this.deps.stageProviders(), new Date(), (id) => this.deps.goals.isRecapping(goal.id, id));
    if (sv) {
      // Staged goals: the grammar and vocabulary live inside the stages.
      this.renderStages(page, goal, sv, rerender);
      this.renderSample(page, goal, mem, saveMem);
      this.renderStageActions(page, goal, sv, rerender);
      this.renderAdjust(page, goal, rerender);
      return;
    }
    this.renderSample(page, goal, mem, saveMem);
    this.renderGrammar(page, goal, sum, providers, mem, saveMem, rerender);
    this.renderVocab(page, goal, sum, providers, mem, saveMem, rerender);
    this.renderActions(page, goal, sum, rerender);
  }

  // ── Buddy ─────────────────────────────────────────────────────

  private renderBuddy(page: HTMLElement, goal: GoalRecord): void {
    const busy = this.deps.goals.isPersonalizing(goal.id);
    const said = buddyText(goal);
    if (!said && !busy) {
      if (goal.source === "ai" && !this.deps.goals.aiReady()) page.createDiv({ cls: "vt-gr-note", text: t("goal.buddy.aiOff") });
      return;
    }
    const box = page.createDiv({ cls: "vt-gr-buddy" });
    box.createSpan({ cls: "vt-gr-buddy-av", text: "✦", attr: { "aria-hidden": "true" } });
    const tx = box.createDiv({ cls: "vt-gr-buddy-tx" });
    tx.createDiv({ cls: "vt-gr-buddy-name", text: t("grammar.map.buddy.name") });
    tx.createEl("p", { text: said ?? t("goal.buddy.writing") });
    const foot = [t("goal.buddy.about", { title: goal.title.zh || goal.text })];
    if (goal.basis?.length) foot.push(t("goal.buddy.basis", { list: goal.basis.join("、") }));
    if (busy) foot.push(t("goal.buddy.rewriting"));
    tx.createDiv({ cls: "vt-gr-small", text: foot.join(" · ") });
  }

  // ── Goal bar ──────────────────────────────────────────────────

  private renderBar(page: HTMLElement, goals: GoalRecord[], selected: string | undefined, onSelect: (id: string) => void): void {
    const bar = page.createDiv({ cls: "vt-goal-bar", attr: { role: "group", "aria-label": t("goal.bar") } });
    for (const g of goals) {
      const b = bar.createEl("button", {
        cls: "vt-goal-pill",
        text: g.title.zh || g.text,
        attr: { type: "button", "aria-pressed": String(g.id === selected) },
      });
      b.addEventListener("click", () => onSelect(g.id));
    }
    const add = bar.createEl("button", { cls: "vt-goal-pill is-add", text: t("goal.add"), attr: { type: "button" } });
    add.addEventListener("click", () => this.deps.openNewGoal(onSelect));
  }

  // ── Title row ─────────────────────────────────────────────────

  private renderTitle(page: HTMLElement, goal: GoalRecord, sum: GoalSummary, rerender: () => void): void {
    const row = page.createDiv({ cls: "vt-goal-title" });
    const tt = row.createDiv({ cls: "vt-goal-title-text" });
    tt.createEl("b", { text: goal.title.zh || goal.text });
    const src = goal.source === "ai" ? t("goal.source.ai") : t("goal.source.preset");
    tt.createSpan({ cls: "vt-gr-small", text: goal.title.en ? `${goal.title.en} · ${src}` : src });
    const pills = tt.createDiv({ cls: "vt-goal-sum" });
    pills.createSpan({ text: t("goal.sum.grammar", { m: sum.grammar.have, n: sum.grammar.total }) });
    if (sum.vocab.total) pills.createSpan({ text: t("goal.sum.vocab", { m: sum.vocab.inList, n: sum.vocab.total }) });
    if (this.replanning) pills.createSpan({ text: t("goal.replanning") });

    const more = row.createEl("button", { cls: "vt-goal-more", text: "⋯", attr: { type: "button", "aria-label": t("goal.menu") } });
    more.addEventListener("click", (e) => {
      const menu = new Menu();
      if (goal.source === "ai") {
        menu.addItem((i) =>
          i
            .setTitle(t("goal.menu.replan"))
            .setIcon("refresh-cw")
            .setDisabled(!this.deps.goals.aiReady() || this.replanning)
            .onClick(() => {
              this.replanning = true;
              rerender();
              void this.deps.goals
                .replan(goal.id)
                .catch((err: unknown) => console.error("Vocab Tracker: couldn't replan the goal", err))
                .finally(() => {
                  this.replanning = false;
                  rerender();
                });
            })
        );
      }
      menu.addItem((i) => i.setTitle(t("goal.menu.adjust")).setIcon("list-checks").onClick(() => this.deps.openAdjust(goal)));
      menu.addItem((i) =>
        i
          .setTitle(t("goal.menu.delete"))
          .setIcon("trash")
          .onClick(() => this.deps.confirmDelete(goal, () => this.deps.goals.delete(goal.id)))
      );
      menu.showAtMouseEvent(e);
    });
  }

  // ── Module shell ──────────────────────────────────────────────

  private shell(
    page: HTMLElement,
    key: GoalModuleKey,
    o: { icon: string; title: string; summary: (el: HTMLElement) => void; ring?: [number, number, string] },
    mem: GoalUiMemory,
    saveMem: (m: GoalUiMemory) => void
  ): HTMLElement | null {
    const open = mem.open.includes(key);
    const box = page.createDiv({ cls: ["vt-goal-mod", `is-${key}`, open ? "is-open" : "is-folded"] });
    const h = box.createEl("button", { cls: "vt-goal-mod-head", attr: { type: "button", "aria-expanded": String(open) } });
    h.createSpan({ cls: "vt-goal-mod-ic", text: o.icon, attr: { "aria-hidden": "true" } });
    const tx = h.createSpan({ cls: "vt-goal-mod-tx" });
    tx.createEl("b", { text: o.title });
    o.summary(tx);
    if (o.ring) ring(h, o.ring[0], o.ring[1], o.ring[2]);
    h.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
    h.addEventListener("click", () => saveMem({ ...mem, open: open ? mem.open.filter((k) => k !== key) : [...mem.open, key] }));
    return open ? box.createDiv({ cls: "vt-goal-mod-body" }) : null;
  }

  // ── 範例成品 ──────────────────────────────────────────────────

  private renderSample(page: HTMLElement, goal: GoalRecord, mem: GoalUiMemory, saveMem: (m: GoalUiMemory) => void): void {
    const body = this.shell(
      page,
      "sample",
      { icon: "¶", title: t("goal.mod.sample"), summary: (el) => el.createSpan({ cls: "vt-gr-small", text: t("goal.mod.sample.sum") }) },
      mem,
      saveMem
    );
    if (!body) return;
    const text = body.createDiv({ cls: "vt-goal-sample" });
    for (const s of goal.sample) {
      for (const seg of sampleSegments(s)) {
        if (seg.skill === undefined) {
          text.createSpan({ text: seg.text });
          continue;
        }
        const color = skillColor(goal, seg.skill);
        const skill = goal.skills[seg.skill];
        const hl = text.createSpan({
          cls: "vt-goal-hl",
          text: seg.text,
          attr: { "data-skill": String(seg.skill), style: `--vt-goal-c: var(--color-${color})` },
        });
        if (skill?.kind === "grammar") hl.setAttr("title", this.deps.providers().grammar.label(skill));
        this.linkHover(page, hl, seg.skill);
      }
      text.createSpan({ text: " " });
    }
    body.createDiv({ cls: "vt-gr-small", text: t("goal.mod.sample.hint") });
  }

  // Hovering a highlighted piece lights its grammar row, and back.
  private linkHover(page: HTMLElement, el: HTMLElement, skill: number): void {
    const set = (on: boolean) => {
      for (const x of Array.from(page.querySelectorAll(`[data-skill="${skill}"]`))) (x as HTMLElement).toggleClass("is-focus", on);
    };
    el.addEventListener("mouseenter", () => set(true));
    el.addEventListener("mouseleave", () => set(false));
  }

  // ── 文法 ──────────────────────────────────────────────────────

  private renderGrammar(
    page: HTMLElement,
    goal: GoalRecord,
    sum: GoalSummary,
    providers: GoalProviders,
    mem: GoalUiMemory,
    saveMem: (m: GoalUiMemory) => void,
    rerender: () => void
  ): void {
    const rows = grammarRows(goal, providers);
    const body = this.shell(
      page,
      "grammar",
      {
        icon: "文",
        title: t("goal.mod.grammar"),
        summary: (el) => {
          const text = rows.strengthen.length
            ? t("goal.mod.grammar.sum", {
                m: sum.grammar.have,
                n: sum.grammar.total,
                k: rows.strengthen.length,
                r: sum.rounds ? rangeText(sum.rounds) : "0",
              })
            : t("goal.mod.grammar.all");
          el.createSpan({ cls: "vt-gr-small", text });
          const dots = el.createSpan({ cls: "vt-goal-dots" });
          for (const r of [...rows.strengthen, ...rows.have].sort((a, b) => a.index - b.index)) {
            dots.createEl("i", {
              cls: r.status === "mastered" ? "is-ok" : "",
              attr: { style: `--vt-goal-c: var(--color-${skillColor(goal, r.index)})`, title: r.title, "data-skill": String(r.index) },
            });
          }
        },
        ring: [sum.grammar.have, sum.grammar.total, t("goal.mod.grammar.ring", { m: sum.grammar.have, n: sum.grammar.total })],
      },
      mem,
      saveMem
    );
    if (!body) return;
    if (rows.strengthen.length) {
      body.createDiv({ cls: "vt-goal-grp", text: t("goal.mod.grammar.strengthen", { n: rows.strengthen.length }) });
      for (const r of rows.strengthen) this.grammarRow(page, body, goal, r, rerender);
    }
    if (rows.have.length) {
      const tg = body.createEl("button", { cls: "vt-goal-grp-toggle", attr: { type: "button", "aria-expanded": String(mem.masteredOpen) } });
      tg.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
      const label = tg.createSpan({ text: t("goal.mod.grammar.have", { n: rows.have.length }) });
      if (!mem.masteredOpen) label.createSpan({ cls: "vt-goal-grp-names", text: `：${rows.have.map((r) => r.title).join("、")}` });
      tg.addEventListener("click", () => saveMem({ ...mem, masteredOpen: !mem.masteredOpen }));
      if (mem.masteredOpen) for (const r of rows.have) this.grammarRow(page, body, goal, r, rerender);
    }
  }

  private grammarRow(page: HTMLElement, body: HTMLElement, goal: GoalRecord, r: GrammarRowView, rerender: () => void): void {
    const key = `${goal.id}#${r.index}`;
    const open = this.openRows.has(key);
    const row = body.createDiv({ cls: ["vt-goal-row", open ? "is-open" : ""], attr: { "data-skill": String(r.index) } });
    const h = row.createEl("button", { cls: "vt-goal-row-head", attr: { type: "button", "aria-expanded": String(open) } });
    h.createSpan({ cls: "vt-goal-sw", attr: { style: `--vt-goal-c: var(--color-${skillColor(goal, r.index)})`, "aria-hidden": "true" } });
    const nm = h.createSpan({ cls: "vt-goal-row-name", text: r.title });
    if (r.level !== "base" && r.status !== "mastered") {
      nm.createSpan({ cls: ["vt-goal-kind", `is-${r.level}`], text: t(r.level === "rich" ? "goal.kind.rich" : "goal.kind.precise") });
    }
    h.createSpan({ cls: ["vt-goal-row-status", `is-${r.status}`], text: `${r.status === "mastered" ? "✓ " : ""}${t(statusKey(r.status))}` });
    h.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
    h.addEventListener("click", () => {
      if (open) this.openRows.delete(key);
      else this.openRows.add(key);
      rerender();
    });
    this.linkHover(page, h, r.index);
    if (!open) return;
    const det = row.createDiv({ cls: "vt-goal-det" });
    if (r.why) det.createSpan({ text: r.why });
    if (r.before && r.after && r.status !== "mastered") {
      const ba = det.createSpan({ cls: "vt-goal-ba" });
      ba.createEl("s", { text: r.before });
      ba.createSpan({ text: `→ ${r.after}` });
    }
    const note =
      r.status === "mastered"
        ? t("goal.row.mastered")
        : r.status === "due"
          ? t("goal.row.due", { r: rangeText(r.estimate) })
          : t("goal.row.progress", { m: r.objectives.stable, n: r.objectives.total, r: rangeText(r.estimate) });
    // 累積題數 (使用者回饋 2026-12-06): every answer on the topic, wherever it
    // was practised, so progress shows even before a key point turns steady.
    const done = r.practiced.answered
      ? t("goal.row.practiced", { n: r.practiced.answered, c: r.practiced.correct })
      : t("goal.row.notPracticed");
    det.createSpan({ cls: "vt-gr-small", text: `${done} · ${note}` });
    const btns = det.createDiv({ cls: "vt-gr-btn-row" });
    learnButton(btns, { label: t("goal.row.openTopic"), icon: "book-open", ghost: true, onClick: () => this.deps.openTopic(r.topicId) });
  }

  // ── 單字與搭配 ────────────────────────────────────────────────

  private renderVocab(
    page: HTMLElement,
    goal: GoalRecord,
    sum: GoalSummary,
    providers: GoalProviders,
    mem: GoalUiMemory,
    saveMem: (m: GoalUiMemory) => void,
    rerender: () => void
  ): void {
    const rows = vocabRows(goal, providers, (id) => this.deps.originOf(id));
    if (!rows.length) return;
    const body = this.shell(
      page,
      "vocab",
      {
        icon: "Aa",
        title: t("goal.mod.vocab"),
        summary: (el) => el.createSpan({ cls: "vt-gr-small", text: t("goal.mod.vocab.sum", { m: sum.vocab.inList, n: sum.vocab.total, k: sum.vocab.mature }) }),
        ring: [sum.vocab.inList, sum.vocab.total, t("goal.mod.vocab.ring", { m: sum.vocab.inList, n: sum.vocab.total })],
      },
      mem,
      saveMem
    );
    if (!body) return;
    const todo = rows.filter((r) => r.state === "none");
    const head = body.createDiv({ cls: "vt-goal-vhead" });
    head.createSpan({ cls: "vt-gr-small", text: todo.length ? t("goal.mod.vocab.hint") : t("goal.mod.vocab.allIn") });
    if (todo.length) {
      learnButton(head, {
        label: t("goal.mod.vocab.addAll", { n: todo.length }),
        icon: "plus",
        ghost: true,
        onClick: () => {
          for (const r of todo) this.openRows.add(`${goal.id}#${r.index}`);
          void this.deps.goals.addAllVocab(goal.id).finally(rerender);
          rerender();
        },
      });
    }
    for (const r of rows) this.vocabRow(body, goal, r, rerender);
  }

  private vocabRow(body: HTMLElement, goal: GoalRecord, r: VocabRowView, rerender: () => void): void {
    const key = `${goal.id}#${r.index}`;
    const open = this.openRows.has(key);
    const busy = this.deps.goals.isAdding(goal.id, r.index);
    const row = body.createDiv({ cls: ["vt-goal-row", open ? "is-open" : ""] });
    const h = row.createDiv({ cls: "vt-goal-row-head is-vocab" });
    const name = h.createEl("button", { cls: "vt-goal-vname", attr: { type: "button", "aria-expanded": String(open) } });
    name.createSpan({ cls: "vt-goal-vtext", text: r.text });
    name.createSpan({ cls: "vt-gr-small", text: r.zh });
    name.addEventListener("click", () => {
      if (open) this.openRows.delete(key);
      else this.openRows.add(key);
      rerender();
    });
    if (busy) h.createSpan({ cls: "vt-goal-row-status", text: t("goal.vocab.adding") });
    else if (r.state === "none") {
      const add = h.createEl("button", { cls: "vt-goal-add", text: t("goal.vocab.add"), attr: { type: "button", "aria-label": t("goal.vocab.addLabel", { word: r.text }) } });
      add.addEventListener("click", () => {
        this.openRows.add(key);
        void this.deps.goals.addVocab(goal.id, r.index).finally(rerender);
        rerender();
      });
    } else {
      h.createSpan({ cls: ["vt-goal-row-status", r.state === "mature" ? "is-mastered" : "is-learning"], text: r.state === "mature" ? `✓ ${t("goal.vocab.mature")}` : t("goal.vocab.learning") });
    }
    if (!open) return;
    const det = row.createDiv({ cls: "vt-goal-det" });
    if (r.example) det.createSpan({ cls: "vt-goal-ex", text: r.example });
    if (r.state === "none") {
      det.createSpan({ cls: "vt-gr-small", text: t("goal.vocab.notIn", { title: goal.title.zh || goal.text }) });
      return;
    }
    const meta = det.createSpan({ cls: "vt-goal-meta" });
    meta.createSpan({ cls: "vt-goal-wchip", text: r.fromGoal ? t("goal.vocab.fromGoal", { title: goal.title.zh || goal.text }) : t("goal.vocab.fromList") });
    if (r.entryId) {
      const id = r.entryId;
      const btns = det.createDiv({ cls: "vt-gr-btn-row" });
      learnButton(btns, { label: t("goal.vocab.openWord"), icon: "file-text", ghost: true, onClick: () => this.deps.openWord(id) });
    }
  }

  // ── Action row ────────────────────────────────────────────────

  private renderActions(page: HTMLElement, goal: GoalRecord, sum: GoalSummary, rerender: () => void): void {
    const row = page.createDiv({ cls: "vt-gr-btn-row vt-goal-actions" });
    const k = sum.grammar.missing.length;
    if (k) {
      learnButton(row, { label: t("goal.practice.cta", { n: k }), icon: "play", cta: true, onClick: () => this.deps.practice(goal.id) });
      row.createSpan({ cls: "vt-gr-small", text: t("goal.practice.hint", { n: ROUND_SIZE, r: sum.rounds ? rangeText(sum.rounds) : "1" }) });
    }
    // 寫寫看: once all the grammar is in hand it takes the main button.
    const allDone = !k && sum.grammar.total > 0;
    learnButton(row, { label: t("goal.write.button"), icon: "pencil", cta: allDone, onClick: () => this.deps.write(goal.id) });
    if (allDone) row.createSpan({ cls: "vt-gr-small", attr: { role: "status" }, text: t("goal.practice.allDone") });
    if (sum.vocab.inList) learnButton(row, { label: t("goal.vocab.review"), icon: "layers", onClick: () => this.deps.reviewVocab(goal.id) });
    // 規劃書 18: a goal without stages can be cut into them.
    if (this.isBusy(goal.id)) row.createSpan({ cls: "vt-gr-small", attr: { role: "status" }, text: t("goal.stage.planning") });
    else learnButton(row, { label: t("goal.stage.plan"), icon: "list-ordered", ghost: true, onClick: () => this.runPlan(goal.id, true, rerender) });
    this.noticeLine(row, goal.id);
  }

  // ── Stages (規劃書 18 P1) ─────────────────────────────────────

  private isBusy(goalId: string): boolean {
    return this.planning.has(goalId) || this.deps.stages.isPlanning(goalId);
  }

  private noticeLine(parent: HTMLElement, goalId: string): void {
    const n = this.notice.get(goalId);
    if (n) parent.createSpan({ cls: "vt-gr-small vt-goal-stage-notice", attr: { role: "status" }, text: n });
  }

  // first = planStages (needs the placement); else planNextRound.
  private runPlan(goalId: string, first: boolean, rerender: () => void): void {
    const go = () => {
      this.planning.add(goalId);
      this.notice.delete(goalId);
      rerender();
      const run = first ? this.deps.stages.planStages(goalId) : this.deps.stages.planNextRound(goalId);
      void run
        .then((o) => {
          const msg = planFailText(o);
          if (msg) this.notice.set(goalId, msg);
        })
        .catch((err: unknown) => {
          console.error("Vocab Tracker: couldn't plan stages", err);
          this.notice.set(goalId, planFailText({ ok: false, reason: "error" })!);
        })
        .finally(() => {
          this.planning.delete(goalId);
          rerender();
        });
    };
    if (first && !this.deps.hasPlacement()) this.deps.startPlacement(go);
    else go();
  }

  private renderStages(page: HTMLElement, goal: GoalRecord, sv: GoalStagesView, rerender: () => void): void {
    const box = page.createDiv({ cls: ["vt-goal-stages", sv.paused ? "is-paused" : ""] });
    box.createDiv({ cls: "vt-goal-grp", text: t("goal.stage.title") });
    for (const st of sv.stages) {
      const key = `${goal.id}/${st.id}`;
      const open = (st.state === "current") !== this.flipped.has(key);
      const el = box.createDiv({ cls: ["vt-goal-stage", `is-${st.state}`, open ? "is-open" : "is-folded"] });
      const h = el.createEl("button", { cls: "vt-goal-stage-head", attr: { type: "button", "aria-expanded": String(open) } });
      h.createSpan({ cls: "vt-goal-stage-mark", text: st.state === "done" ? "✓" : st.state === "current" ? "●" : "○", attr: { "aria-hidden": "true" } });
      const tx = h.createSpan({ cls: "vt-goal-stage-tx" });
      tx.createEl("b", { text: st.title });
      tx.createSpan({ cls: "vt-gr-small", text: t("goal.stage.learnAble", { s: st.canDo }) });
      if (st.dayText) h.createSpan({ cls: "vt-goal-stage-day", text: st.dayText });
      h.createSpan({ cls: "vt-gr-chev", text: "▶", attr: { "aria-hidden": "true" } });
      h.addEventListener("click", () => {
        if (this.flipped.has(key)) this.flipped.delete(key);
        else this.flipped.add(key);
        rerender();
      });
      if (!open) continue;
      const body = el.createDiv({ cls: "vt-goal-stage-body" });
      if (!st.practices.length) body.createSpan({ cls: "vt-gr-small", text: t("goal.stage.noPractice") });
      for (const pv of st.practices) this.renderPractice(body, goal, pv);
      if (st.recap || st.recapping) {
        const rc = body.createDiv({ cls: "vt-gr-buddy vt-goal-stage-recap" });
        rc.createSpan({ cls: "vt-gr-buddy-av", text: "✦", attr: { "aria-hidden": "true" } });
        const rt = rc.createDiv({ cls: "vt-gr-buddy-tx" });
        rt.createDiv({ cls: "vt-gr-buddy-name", text: t("grammar.map.buddy.name") });
        rt.createEl("p", { text: st.recap ?? L.recapping, attr: st.recap ? {} : { role: "status" } });
      }
    }
  }

  private renderPractice(body: HTMLElement, goal: GoalRecord, pv: PracticeView): void {
    const row = body.createDiv({ cls: ["vt-goal-practice", `is-${pv.kind}`, pv.total > 0 && pv.done >= pv.total ? "is-done" : ""] });
    const top = row.createDiv({ cls: "vt-goal-practice-top" });
    top.createSpan({ cls: "vt-goal-practice-label", text: pv.label });
    top.createSpan({ cls: "vt-goal-practice-num", text: `${pv.done}/${pv.total}` });
    const bar = row.createDiv({ cls: "vt-goal-practice-bar", attr: { role: "img", "aria-label": `${pv.done}/${pv.total}` } });
    bar.createDiv({ cls: "vt-goal-practice-fill", attr: { style: `width: ${Math.round(pv.ratio * 100)}%` } });
    const go = (): void => {
      if (pv.kind === "vocab") this.deps.reviewVocab(goal.id);
      else if (pv.kind === "grammar") this.deps.practiceStage(goal.id);
      else if (pv.kind === "poly") this.deps.openPoly(pv.senseIds ?? []);
      else this.deps.write(goal.id);
    };
    learnButton(top, { label: t("goal.stage.go"), icon: pv.kind === "work" ? "pencil" : "play", ghost: true, onClick: go });
  }

  private renderAdjust(page: HTMLElement, goal: GoalRecord, rerender: () => void): void {
    const a = this.deps.adjustChat;
    if (!a) return;
    mountAdjustChat(page.createDiv(), {
      ...a,
      goalId: () => goal.id,
      stageName: (id) => {
        const i = goal.stages?.findIndex((s) => s.id === id) ?? -1;
        return i < 0 ? id : `${i + 1} · ${goal.stages![i].title}`;
      },
      onApplied: rerender,
    });
  }

  private renderStageActions(page: HTMLElement, goal: GoalRecord, sv: GoalStagesView, rerender: () => void): void {
    const row = page.createDiv({ cls: "vt-gr-btn-row vt-goal-actions vt-goal-stage-actions" });
    if (sv.paused) {
      row.createSpan({ cls: "vt-goal-stage-paused", text: t("goal.stage.paused") });
      learnButton(row, {
        label: t("goal.stage.resume"),
        icon: "play",
        cta: true,
        onClick: () => {
          if (this.deps.stages.resume(goal.id)) this.notice.delete(goal.id);
          else this.notice.set(goal.id, t("goal.stage.resumeFail"));
          rerender();
        },
      });
      this.noticeLine(row, goal.id);
      return;
    }
    const cur: StageView | undefined = sv.stages.find((s) => s.id === sv.currentId);
    if (sv.roundDone) {
      row.createSpan({ cls: "vt-gr-small", attr: { role: "status" }, text: t("goal.stage.roundDone") });
      if (this.isBusy(goal.id)) row.createSpan({ cls: "vt-gr-small", attr: { role: "status" }, text: t("goal.stage.planning") });
      else learnButton(row, { label: t("goal.stage.planNext"), icon: "list-ordered", cta: true, onClick: () => this.runPlan(goal.id, false, rerender) });
    } else if (cur) {
      if (this.askFeedback.has(cur.id)) {
        row.createSpan({ cls: "vt-gr-small", text: t("goal.stage.howMuch") });
        const pick = (fb: StageFeedback, label: string, cta: boolean) =>
          learnButton(row, {
            label,
            cta,
            onClick: () => {
              this.askFeedback.delete(cur.id);
              this.notice.delete(goal.id);
              this.deps.stages.completeStage(goal.id, cur.id, fb);
              rerender();
            },
          });
        pick("tooMuch", t("goal.stage.tooMuch"), false);
        pick("right", t("goal.stage.right"), true);
        pick("tooLittle", t("goal.stage.tooLittle"), false);
      } else if (cur.canComplete) {
        learnButton(row, {
          label: t("goal.stage.stageDone"),
          icon: "check",
          cta: true,
          onClick: () => {
            this.askFeedback.add(cur.id);
            rerender();
          },
        });
      }
      learnButton(row, {
        label: t("goal.stage.extend"),
        icon: "calendar-plus",
        ghost: true,
        onClick: () => {
          this.deps.stages.extendStage(goal.id, cur.id, 2);
          rerender();
        },
      });
    }
    learnButton(row, {
      label: t("goal.stage.pause"),
      icon: "pause",
      ghost: true,
      onClick: () => {
        this.deps.stages.pause(goal.id);
        rerender();
      },
    });
    this.noticeLine(row, goal.id);
  }
}
