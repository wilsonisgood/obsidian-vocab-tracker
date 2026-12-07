import type { TodayItem } from "../../core/goals/today";
import { learnButton } from "../blocks/learnUi";

// 規劃書 18 P2: the one-line goal + stage strip with 今天 3 件事 chips under
// it, shown on the Buddy page and in the orb popover.

const L = {
  today: "今天",
  noGoal: "還沒有進行中的目標",
  more: "你最近每天練得比設定的多，要不要調高每日分鐘？",
  less: "你最近每天練得比設定的少，要不要調低每日分鐘？",
  settings: "去設定",
  done: "已完成",
};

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
  if (!view.goals.length) goals.createSpan({ cls: "vt-buddy-stagebar-empty", text: L.noGoal });
  for (const g of view.goals) {
    const row = goals.createDiv({ cls: "vt-buddy-stagebar-goal" });
    row.createSpan({ cls: "vt-buddy-stagebar-title", text: g.title });
    const meta = [g.stage, g.day].filter(Boolean).join(" · ");
    if (meta) row.createSpan({ cls: "vt-buddy-stagebar-meta", text: meta });
  }
  if (view.today.length) {
    const chips = el.createDiv({ cls: "vt-buddy-stagebar-today" });
    chips.createSpan({ cls: "vt-buddy-stagebar-label", text: L.today });
    for (const it of view.today) {
      const chip = chips.createEl("button", {
        cls: `vt-buddy-chip${it.done ? " is-done" : ""}`,
        attr: { type: "button", ...(it.done ? { "aria-label": `${it.label}（${L.done}）` } : {}) },
      });
      chip.createSpan({ cls: "vt-buddy-chip-box", text: it.done ? "✓" : "" });
      chip.createSpan({ text: it.label });
      chip.addEventListener("click", () => deps.go(it.go));
    }
  }
  if (view.reminder) {
    const r = el.createDiv({ cls: "vt-buddy-stagebar-reminder" });
    r.createSpan({ text: view.reminder === "more" ? L.more : L.less });
    learnButton(r, { label: L.settings, ghost: true, onClick: () => deps.openSettings() });
  }
}
