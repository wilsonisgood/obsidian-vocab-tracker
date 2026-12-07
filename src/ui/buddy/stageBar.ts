import type { TodayItem } from "../../core/goals/today";
import { t } from "../../core/i18n";
import { learnButton } from "../blocks/learnUi";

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
}

export interface StageBarDeps {
  go(id: string): void;
  openSettings(): void;
}

export function renderStageBar(el: HTMLElement, view: StageBarView, deps: StageBarDeps): void {
  el.empty();
  el.addClass("vt-buddy-stagebar");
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
