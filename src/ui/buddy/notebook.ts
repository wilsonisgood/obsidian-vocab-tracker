import { Notice } from "obsidian";
import { t } from "../../core/i18n";
import type { CardView } from "../../core/buddy/cards";
import type { GoalRecord } from "../../core/goals/model";
import { localDayOf } from "../../core/learner/reading";
import type { TopicLogEntry } from "../../core/learner/topicLog";
import { learnButton } from "../blocks/learnUi";
import {
  cardIcon,
  dayRows,
  groupByGoal,
  harvestRows,
  visibleCards,
  wherePills,
  type NotebookView,
} from "./notebookModel";

// 筆記本: the Buddy page's 整理 tab (規劃書 18 §6.2 ③, design sheet s4).
// Three views of the same knowledge cards: by knowledge point, by goal, by day.

export interface NotebookEntryRef {
  threadId: string;
  start: number;
  notePath?: string;
}

export interface NotebookDeps {
  cards(): CardView[];
  goals(): readonly GoalRecord[];
  log(): readonly TopicLogEntry[];
  // 練習狀況 line of one card ("最近 8 題答對 6 題"); undefined hides the row.
  practiceStatus(key: string): string | undefined;
  // Opens the daily note at the section of one tidied batch.
  openNote(entry: NotebookEntryRef): void;
  practice(key: string): void;
  rename(key: string, title: string): void;
  hide(key: string, hidden: boolean): void;
  merge(from: string, into: string): void;
  label(key: string): string;
  now?: () => Date;
  // 現在整理 (18b U4): hand-tidy the open conversation. Omitted = no button.
  tidy?: { can(): boolean; run(): Promise<number> };
}

export function mountNotebook(el: HTMLElement, deps: NotebookDeps): { refresh(): void } {
  let view: NotebookView = "topic";
  let showHidden = false;
  const open = new Set<string>();
  const editing = new Map<string, "rename" | "merge">();

  function render(): void {
    el.empty();
    el.addClass("vt-notebook");
    const tabs = el.createDiv({ cls: "vt-nb-tabs" });
    for (const [v, label] of [["topic", t("buddy.notebook.byTopic")], ["goal", t("buddy.notebook.byGoal")], ["day", t("buddy.notebook.byDay")]] as const) {
      const b = tabs.createEl("button", { cls: "vt-nb-tab", text: label, attr: { type: "button", "aria-pressed": String(view === v) } });
      b.addEventListener("click", () => {
        view = v;
        render();
      });
    }
    const all = deps.cards();
    if (all.length || view !== "topic") renderTidy(el);
    const shown = visibleCards(all, showHidden);
    if (view === "topic") renderTopics(el.createDiv({ cls: "vt-nb-pane" }), all, shown);
    else if (view === "goal") renderGoals(el.createDiv({ cls: "vt-nb-pane" }), visibleCards(all, false));
    else renderDays(el.createDiv({ cls: "vt-nb-pane" }));
  }

  function renderTidy(parent: HTMLElement): void {
    const tidy = deps.tidy;
    if (!tidy) return;
    const row = parent.createDiv({ cls: "vt-nb-tidy" });
    const can = tidy.can();
    const btn = row.createEl("button", { cls: "vt-nb-tidy-btn", text: t("buddy.notebook.tidyNow"), attr: { type: "button" } });
    btn.disabled = !can;
    if (!can) row.createSpan({ cls: "vt-nb-faint vt-nb-small", text: t("buddy.notebook.tidyNeedMore") });
    btn.addEventListener("click", () => {
      btn.disabled = true;
      btn.setText(t("buddy.notebook.tidying"));
      void tidy
        .run()
        .then((n) => new Notice(n > 0 ? t("buddy.notebook.tidyDone", { n }) : t("buddy.notebook.tidyNeedMore")))
        .catch((e) => {
          console.error("Vocab Tracker: manual tidy failed", e);
          new Notice(t("buddy.notebook.tidyFailed"));
        })
        .finally(() => render());
    });
  }

  function renderTopics(pane: HTMLElement, all: CardView[], shown: CardView[]): void {
    if (!shown.length && !all.length) {
      pane.createEl("b", { cls: "vt-nb-empty-title", text: t("buddy.notebook.emptyTitle") });
      pane.createEl("p", { cls: "vt-nb-empty", text: t("buddy.notebook.emptyBody") });
      renderTidy(pane);
    }
    for (const v of shown) renderCard(pane, v, all);
    const hiddenN = all.filter((v) => v.hidden).length;
    if (hiddenN) {
      const b = pane.createEl("button", { cls: "vt-nb-link", text: showHidden ? t("buddy.notebook.hideHidden") : t("buddy.notebook.showHidden", { n: hiddenN }), attr: { type: "button" } });
      b.addEventListener("click", () => {
        showHidden = !showHidden;
        render();
      });
    }
  }

  function renderCard(parent: HTMLElement, v: CardView, all: CardView[]): void {
    const isOpen = open.has(v.key);
    const card = parent.createDiv({ cls: `vt-nb-card${isOpen ? " is-open" : ""}${v.hidden ? " is-hidden" : ""}` });
    const head = card.createEl("button", { cls: "vt-nb-head", attr: { type: "button", "aria-expanded": String(isOpen) } });
    head.createSpan({ cls: "vt-nb-icon", text: cardIcon(v.key) });
    head.createEl("b", { text: v.title });
    head.createSpan({ cls: "vt-nb-count", text: t("buddy.notebook.harvest", { n: v.entries.length }) });
    head.addEventListener("click", () => {
      if (open.has(v.key)) open.delete(v.key);
      else open.add(v.key);
      render();
    });
    const pills = wherePills(v, deps.goals(), t("buddy.notebook.shared"));
    if (pills.length) {
      const where = card.createDiv({ cls: "vt-nb-where" });
      for (const p of pills) where.createSpan({ cls: `vt-nb-pill${p.shared ? " is-shared" : ""}`, text: p.text });
    }
    if (!isOpen) return;
    const body = card.createDiv({ cls: "vt-nb-body" });
    const u = body.createDiv({ cls: "vt-nb-sec" });
    u.createSpan({ cls: "vt-nb-lab", text: t("buddy.notebook.understanding") });
    u.createEl("p", { cls: v.understanding ? "" : "vt-nb-faint", text: v.understanding ?? t("buddy.notebook.notYet") });
    const h = body.createDiv({ cls: "vt-nb-sec" });
    h.createSpan({ cls: "vt-nb-lab", text: t("buddy.notebook.harvests") });
    const ul = h.createEl("ul", { cls: "vt-nb-list" });
    for (const row of harvestRows(v, deps.log())) {
      const li = ul.createEl("li");
      li.createSpan({ text: row.topics || "—" });
      const from = li.createEl("a", { cls: "vt-nb-from", text: `${row.day} ›`, attr: { href: "#" } });
      from.addEventListener("click", (e) => {
        e.preventDefault();
        deps.openNote(row.entry);
      });
    }
    const status = deps.practiceStatus(v.key);
    if (status) {
      const p = body.createDiv({ cls: "vt-nb-sec" });
      p.createSpan({ cls: "vt-nb-lab", text: t("buddy.notebook.practice") });
      p.createEl("p", { cls: "vt-nb-small", text: status });
    }
    const mode = editing.get(v.key);
    if (mode) renderEditor(body, v, all, mode);
    const row = body.createDiv({ cls: "vt-nb-actions" });
    learnButton(row, { label: t("buddy.notebook.goPractice"), cta: true, onClick: () => deps.practice(v.key) });
    learnButton(row, {
      label: t("buddy.notebook.mergeRename"),
      onClick: () => {
        editing.set(v.key, "rename");
        render();
      },
    });
    learnButton(row, { label: v.hidden ? t("buddy.notebook.unhide") : t("buddy.notebook.hide"), ghost: true, onClick: () => { deps.hide(v.key, !v.hidden); render(); } });
  }

  function renderEditor(parent: HTMLElement, v: CardView, all: CardView[], mode: "rename" | "merge"): void {
    const box = parent.createDiv({ cls: "vt-nb-editor" });
    const switcher = box.createDiv({ cls: "vt-nb-tabs is-small" });
    for (const [m, label] of [["rename", t("buddy.notebook.nameLabel")], ["merge", t("buddy.notebook.mergeInto")]] as const) {
      const b = switcher.createEl("button", { cls: "vt-nb-tab", text: label, attr: { type: "button", "aria-pressed": String(mode === m) } });
      b.addEventListener("click", () => {
        editing.set(v.key, m);
        render();
      });
    }
    const row = box.createDiv({ cls: "vt-nb-editrow" });
    if (mode === "rename") {
      const input = row.createEl("input", { cls: "vt-nb-input", attr: { type: "text", value: v.title, "aria-label": t("buddy.notebook.nameLabel") } });
      input.value = v.title;
      learnButton(row, {
        label: t("buddy.notebook.ok"),
        cta: true,
        onClick: () => {
          deps.rename(v.key, input.value);
          editing.delete(v.key);
          render();
        },
      });
    } else {
      const select = row.createEl("select", { cls: "dropdown vt-nb-input", attr: { "aria-label": t("buddy.notebook.mergeInto") } });
      select.createEl("option", { text: t("buddy.notebook.mergePick"), attr: { value: "" } });
      for (const o of all) if (o.key !== v.key && !o.hidden) select.createEl("option", { text: o.title, attr: { value: o.key } });
      learnButton(row, {
        label: t("buddy.notebook.ok"),
        cta: true,
        onClick: () => {
          if (!select.value) return;
          deps.merge(v.key, select.value);
          editing.delete(v.key);
          open.delete(v.key);
          render();
        },
      });
    }
    learnButton(row, { label: t("buddy.notebook.cancel"), ghost: true, onClick: () => { editing.delete(v.key); render(); } });
  }

  function renderGoals(pane: HTMLElement, shown: CardView[]): void {
    const groups = groupByGoal(shown, deps.goals());
    if (!groups.length) pane.createEl("p", { cls: "vt-nb-empty", text: t("buddy.notebook.noGoalCards") });
    for (const g of groups) {
      const box = pane.createDiv({ cls: "vt-nb-goal" });
      box.createEl("b", { text: g.title });
      for (const s of g.stages) {
        const row = box.createDiv({ cls: `vt-nb-stage${s.current ? " is-current" : ""}` });
        row.createSpan({ text: s.title + (s.current ? t("buddy.notebook.current") : "") });
        const names = row.createSpan({ cls: "vt-nb-stage-cards" });
        s.cards.forEach((c, i) => {
          if (i) names.appendText(" · ");
          const a = names.createEl("a", { text: c.title, attr: { href: "#" } });
          a.addEventListener("click", (e) => {
            e.preventDefault();
            view = "topic";
            open.add(c.key);
            render();
          });
        });
      }
    }
    if (groups.length) pane.createEl("p", { cls: "vt-nb-faint vt-nb-small", text: t("buddy.notebook.sameCard") });
  }

  function renderDays(pane: HTMLElement): void {
    const today = localDayOf((deps.now ?? (() => new Date()))());
    const days = dayRows(deps.log(), deps.label, today, t("buddy.notebook.today"));
    if (!days.length) pane.createEl("p", { cls: "vt-nb-empty", text: t("buddy.notebook.empty") });
    for (const d of days) {
      const box = pane.createDiv({ cls: "vt-nb-day" });
      box.createEl("b", { text: d.label });
      for (const e of d.entries) {
        const row = box.createDiv({ cls: "vt-nb-dayrow" });
        row.createSpan({ text: e.text || "—" });
        const a = row.createEl("a", { text: t("buddy.notebook.openNote"), attr: { href: "#" } });
        a.addEventListener("click", (ev) => {
          ev.preventDefault();
          deps.openNote({ threadId: e.entry.threadId, start: e.entry.start, ...(e.entry.notePath ? { notePath: e.entry.notePath } : {}) });
        });
      }
    }
    if (days.length) pane.createEl("p", { cls: "vt-nb-faint vt-nb-small", text: t("buddy.notebook.dayNote") });
  }

  render();
  return { refresh: render };
}
