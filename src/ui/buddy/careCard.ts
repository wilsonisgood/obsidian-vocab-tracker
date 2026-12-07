import { t } from "../../core/i18n";
import { learnButton } from "../blocks/learnUi";
import { HOLIDAY_CHOICES, type CareCardDeps, type CareCardView } from "./careCardModel";

export * from "./careCardModel";

export function renderCareCard(el: HTMLElement, view: CareCardView, deps: CareCardDeps): void {
  el.empty();
  el.addClass("vt-buddy-care");
  el.addClass(`is-${view.kind}`);
  el.createDiv({ cls: "vt-buddy-care-text", text: view.kind === "holiday" ? t("buddy.care.holidayLabel") : view.text });
  const row = el.createDiv({ cls: "vt-buddy-care-actions" });
  if (view.kind === "holiday") {
    for (const d of HOLIDAY_CHOICES) learnButton(row, { label: t("buddy.care.holidayDays", { n: d }), onClick: () => deps.holiday?.(d) });
    learnButton(row, { label: t("buddy.care.reduceNo"), ghost: true, onClick: () => deps.no() });
    return;
  }
  learnButton(row, { label: view.kind === "welcome" ? t("buddy.care.welcomeYes") : t("buddy.care.reduceYes"), cta: true, onClick: () => deps.yes() });
  if (view.kind === "reduce") learnButton(row, { label: t("buddy.care.reduceNo"), ghost: true, onClick: () => deps.no() });
}
