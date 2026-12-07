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
// i18n lands at integration (buddy.notebook.*).
const L = {
  byTopic: "依知識點",
  byGoal: "依目標",
  byDay: "依日期",
  understanding: "你現在的理解",
  notYet: "還沒整理",
  harvest: (n: number) => `${n} 條收穫`,
  harvests: "收穫",
  practice: "練習狀況",
  shared: "共通",
  goPractice: "去練",
  mergeRename: "合併／改名",
  hide: "隱藏",
  unhide: "取消隱藏",
  showHidden: (n: number) => `顯示已隱藏的 ${n} 張`,
  hideHidden: "收起已隱藏的",
  empty: "還沒有知識點卡。和 Buddy 聊過、整理完之後，聊到的知識點會收在這裡。",
  noGoalCards: "目標的階段裡還沒有聊過的知識點。",
  openNote: "打開每日筆記 ›",
  today: "今天",
  nameLabel: "名稱",
  mergeInto: "合併到…",
  mergePick: "選一張卡",
  ok: "好",
  cancel: "取消",
  sameCard: "同一張卡出現在兩個目標下，是同一張，不是複製。",
  dayNote: "這就是每日筆記，原樣保留。",
  current: "（這週）",
};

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
    for (const [v, label] of [["topic", L.byTopic], ["goal", L.byGoal], ["day", L.byDay]] as const) {
      const b = tabs.createEl("button", { cls: "vt-nb-tab", text: label, attr: { type: "button", "aria-pressed": String(view === v) } });
      b.addEventListener("click", () => {
        view = v;
        render();
      });
    }
    const all = deps.cards();
    const shown = visibleCards(all, showHidden);
    if (view === "topic") renderTopics(el.createDiv({ cls: "vt-nb-pane" }), all, shown);
    else if (view === "goal") renderGoals(el.createDiv({ cls: "vt-nb-pane" }), visibleCards(all, false));
    else renderDays(el.createDiv({ cls: "vt-nb-pane" }));
  }

  function renderTopics(pane: HTMLElement, all: CardView[], shown: CardView[]): void {
    if (!shown.length && !all.length) pane.createEl("p", { cls: "vt-nb-empty", text: L.empty });
    for (const v of shown) renderCard(pane, v, all);
    const hiddenN = all.filter((v) => v.hidden).length;
    if (hiddenN) {
      const b = pane.createEl("button", { cls: "vt-nb-link", text: showHidden ? L.hideHidden : L.showHidden(hiddenN), attr: { type: "button" } });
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
    head.createSpan({ cls: "vt-nb-count", text: L.harvest(v.entries.length) });
    head.addEventListener("click", () => {
      if (open.has(v.key)) open.delete(v.key);
      else open.add(v.key);
      render();
    });
    const pills = wherePills(v, deps.goals(), L.shared);
    if (pills.length) {
      const where = card.createDiv({ cls: "vt-nb-where" });
      for (const p of pills) where.createSpan({ cls: `vt-nb-pill${p.shared ? " is-shared" : ""}`, text: p.text });
    }
    if (!isOpen) return;
    const body = card.createDiv({ cls: "vt-nb-body" });
    const u = body.createDiv({ cls: "vt-nb-sec" });
    u.createSpan({ cls: "vt-nb-lab", text: L.understanding });
    u.createEl("p", { cls: v.understanding ? "" : "vt-nb-faint", text: v.understanding ?? L.notYet });
    const h = body.createDiv({ cls: "vt-nb-sec" });
    h.createSpan({ cls: "vt-nb-lab", text: L.harvests });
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
      p.createSpan({ cls: "vt-nb-lab", text: L.practice });
      p.createEl("p", { cls: "vt-nb-small", text: status });
    }
    const mode = editing.get(v.key);
    if (mode) renderEditor(body, v, all, mode);
    const row = body.createDiv({ cls: "vt-nb-actions" });
    learnButton(row, { label: L.goPractice, cta: true, onClick: () => deps.practice(v.key) });
    learnButton(row, {
      label: L.mergeRename,
      onClick: () => {
        editing.set(v.key, "rename");
        render();
      },
    });
    learnButton(row, { label: v.hidden ? L.unhide : L.hide, ghost: true, onClick: () => { deps.hide(v.key, !v.hidden); render(); } });
  }

  function renderEditor(parent: HTMLElement, v: CardView, all: CardView[], mode: "rename" | "merge"): void {
    const box = parent.createDiv({ cls: "vt-nb-editor" });
    const switcher = box.createDiv({ cls: "vt-nb-tabs is-small" });
    for (const [m, label] of [["rename", L.nameLabel], ["merge", L.mergeInto]] as const) {
      const b = switcher.createEl("button", { cls: "vt-nb-tab", text: label, attr: { type: "button", "aria-pressed": String(mode === m) } });
      b.addEventListener("click", () => {
        editing.set(v.key, m);
        render();
      });
    }
    const row = box.createDiv({ cls: "vt-nb-editrow" });
    if (mode === "rename") {
      const input = row.createEl("input", { cls: "vt-nb-input", attr: { type: "text", value: v.title, "aria-label": L.nameLabel } });
      input.value = v.title;
      learnButton(row, {
        label: L.ok,
        cta: true,
        onClick: () => {
          deps.rename(v.key, input.value);
          editing.delete(v.key);
          render();
        },
      });
    } else {
      const select = row.createEl("select", { cls: "dropdown vt-nb-input", attr: { "aria-label": L.mergeInto } });
      select.createEl("option", { text: L.mergePick, attr: { value: "" } });
      for (const o of all) if (o.key !== v.key && !o.hidden) select.createEl("option", { text: o.title, attr: { value: o.key } });
      learnButton(row, {
        label: L.ok,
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
    learnButton(row, { label: L.cancel, ghost: true, onClick: () => { editing.delete(v.key); render(); } });
  }

  function renderGoals(pane: HTMLElement, shown: CardView[]): void {
    const groups = groupByGoal(shown, deps.goals());
    if (!groups.length) pane.createEl("p", { cls: "vt-nb-empty", text: L.noGoalCards });
    for (const g of groups) {
      const box = pane.createDiv({ cls: "vt-nb-goal" });
      box.createEl("b", { text: g.title });
      for (const s of g.stages) {
        const row = box.createDiv({ cls: `vt-nb-stage${s.current ? " is-current" : ""}` });
        row.createSpan({ text: s.title + (s.current ? L.current : "") });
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
    if (groups.length) pane.createEl("p", { cls: "vt-nb-faint vt-nb-small", text: L.sameCard });
  }

  function renderDays(pane: HTMLElement): void {
    const today = localDayOf((deps.now ?? (() => new Date()))());
    const days = dayRows(deps.log(), deps.label, today, L.today);
    if (!days.length) pane.createEl("p", { cls: "vt-nb-empty", text: L.empty });
    for (const d of days) {
      const box = pane.createDiv({ cls: "vt-nb-day" });
      box.createEl("b", { text: d.label });
      for (const e of d.entries) {
        const row = box.createDiv({ cls: "vt-nb-dayrow" });
        row.createSpan({ text: e.text || "—" });
        const a = row.createEl("a", { text: L.openNote, attr: { href: "#" } });
        a.addEventListener("click", (ev) => {
          ev.preventDefault();
          deps.openNote({ threadId: e.entry.threadId, start: e.entry.start, ...(e.entry.notePath ? { notePath: e.entry.notePath } : {}) });
        });
      }
    }
    if (days.length) pane.createEl("p", { cls: "vt-nb-faint vt-nb-small", text: L.dayNote });
  }

  render();
  return { refresh: render };
}
