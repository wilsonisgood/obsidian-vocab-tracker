import type { TodayItem } from "../../core/goals/today";
import { t } from "../../core/i18n";
import { learnButton } from "../blocks/learnUi";
import { renderCareCard, type CareCardDeps, type CareCardView } from "./careCard";

// 規劃書 18 P3 整合 A: strings pending i18n.
const L = { holidayLink: "想放個假？" };

// 規劃書 18 P2: the one-line goal + stage strip with 今天 3 件事 chips under
// it, shown on the Buddy page and in the orb popover.

export function todayLabel(it: TodayItem): string {
  if (it.kind === "review") return it.n > 0 ? t("buddy.today.review", { n: it.n }) : t("buddy.today.reviewDone");
  if (it.kind === "newWords") return t("buddy.today.newWords", { n: it.n });
  return t("buddy.today.grammar", { n: it.n });
}

export interface StageBarView {
  goals: { title: string; stage?: string; day?: string }[];
  today: TodayItem[];
  reminder?: "more" | "less" | null;
  // 照顧心態卡 (規劃書 18 P3): the card to show above the bar (or none), and what its buttons do.
  care?: CareCardView | null;
  careDeps?: CareCardDeps;
}

export interface StageBarDeps {
  go(id: string): void;
  openSettings(): void;
}

export function renderStageBar(el: HTMLElement, view: StageBarView, deps: StageBarDeps): void {
  el.empty();
  el.addClass("vt-buddy-stagebar");
  if (view.careDeps) renderCare(el, view.care ?? null, view.careDeps);
  const goals = el.createDiv({ cls: "vt-buddy-stagebar-goals" });
  if (!view.goals.length) goals.createSpan({ cls: "vt-buddy-stagebar-empty", text: t("buddy.stage.noGoal") });
  for (const g of view.goals) {
    const row = goals.createDiv({ cls: "vt-buddy-stagebar-goal" });
    row.createSpan({ cls: "vt-buddy-stagebar-title", text: g.title });
    const meta = [g.stage, g.day].filter(Boolean).join(" · ");
    if (meta) row.createSpan({ cls: "vt-buddy-stagebar-meta", text: meta });
  }
  if (view.today.length) {
    const chips = el.createDiv({ cls: "vt-buddy-stagebar-today" });
    chips.createSpan({ cls: "vt-buddy-stagebar-label", text: t("buddy.stage.today") });
    for (const it of view.today) {
      const label = todayLabel(it);
      const chip = chips.createEl("button", {
        cls: `vt-buddy-chip${it.done ? " is-done" : ""}`,
        attr: { type: "button", ...(it.done ? { "aria-label": `${label}（${t("buddy.stage.done")}）` } : {}) },
      });
      chip.createSpan({ cls: "vt-buddy-chip-box", text: it.done ? "✓" : "" });
      chip.createSpan({ text: label });
      chip.addEventListener("click", () => deps.go(it.go));
    }
  }
  if (view.reminder) {
    const r = el.createDiv({ cls: "vt-buddy-stagebar-reminder" });
    r.createSpan({ text: view.reminder === "more" ? t("buddy.stage.more") : t("buddy.stage.less") });
    learnButton(r, { label: t("buddy.stage.settings"), ghost: true, onClick: () => deps.openSettings() });
  }
}

// The care card (or the quiet 「想放個假？」 link when there is no card). A button
// answers once and the card goes away; the next redraw reads the new state.
function renderCare(el: HTMLElement, card: CareCardView | null, deps: CareCardDeps): void {
  const host = el.createDiv();
  const once = (f: (() => void) | undefined) => (f ? () => { f(); host.remove(); } : undefined);
  const wrapped: CareCardDeps = { yes: once(deps.yes)!, no: once(deps.no)!, holiday: deps.holiday ? (d) => { deps.holiday?.(d); host.remove(); } : undefined };
  if (card) return renderCareCard(host, card, wrapped);
  if (!deps.holiday) return;
  const link = host.createEl("button", { cls: "vt-buddy-holiday-link", text: L.holidayLink, attr: { type: "button" } });
  link.addEventListener("click", () => {
    host.empty();
    renderCareCard(host, { kind: "holiday", text: "" }, { ...wrapped, no: () => { host.empty(); renderCare(host, null, deps); } });
  });
}
