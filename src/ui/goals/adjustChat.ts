import { t } from "../../core/i18n";
import type { AdjustApply, AdjustChange, AdjustProposal } from "../../services/goals/GoalAdjust";
import { learnButton } from "../blocks/learnUi";

// 規劃書 18 P3 §6 跟 Buddy 改目標: one input under the goal preview's stages.
// Buddy answers with a proposal card; nothing changes until 「好」.

export interface AdjustChatDeps {
  goalId(): string;
  ready(): boolean;
  propose(goalId: string, say: string): Promise<AdjustProposal | null>;
  apply(goalId: string, changes: readonly AdjustChange[]): AdjustApply;
  // The stage's display name (e.g. "階段 2 · 我的一天"); id when unknown.
  stageName?(stageId: string): string;
  // After a change was applied (re-render the preview).
  onApplied(): void;
}

// One line per field a change touches, for the proposal card.
export function changeLines(c: AdjustChange): string[] {
  const out: string[] = [];
  if (c.title) out.push(`${t("goal.adjust.chat.title")}：${c.title}`);
  if (c.canDo) out.push(`${t("goal.adjust.chat.canDo")}：${c.canDo}`);
  if (c.days !== undefined) out.push(t("goal.adjust.chat.days", { n: c.days }));
  if (c.addWords?.length) out.push(`${t("goal.adjust.chat.addWords")}：${c.addWords.join(", ")}`);
  if (c.removeWords?.length) out.push(`${t("goal.adjust.chat.removeWords")}：${c.removeWords.join(", ")}`);
  if (c.topicIds?.length) out.push(`${t("goal.adjust.chat.topics")}：${c.topicIds.join(", ")}`);
  return out;
}

export function mountAdjustChat(el: HTMLElement, deps: AdjustChatDeps): { refresh(): void } {
  el.addClass("vt-adjust");
  let busy = false;
  const render = () => {
    el.empty();
    if (!deps.ready()) {
      el.createDiv({ cls: "vt-adjust-note", text: t("goal.adjust.chat.offline") });
      return;
    }
    const form = el.createDiv({ cls: "vt-adjust-form" });
    const input = form.createEl("input", { cls: "vt-adjust-input", attr: { type: "text", placeholder: t("goal.adjust.chat.placeholder") } });
    const out = el.createDiv({ cls: "vt-adjust-out" });
    const send = learnButton(form, { label: t("goal.adjust.chat.send"), onClick: () => void submit() });
    const submit = async () => {
      const say = input.value.trim();
      if (!say || busy) return;
      busy = true;
      send.disabled = true;
      out.empty();
      out.createDiv({ cls: "vt-adjust-note", text: t("goal.adjust.chat.thinking") });
      let p: AdjustProposal | null = null;
      try {
        p = await deps.propose(deps.goalId(), say);
      } catch (e) {
        console.error("Vocab Tracker: goal.adjust failed", e);
      }
      busy = false;
      send.disabled = false;
      out.empty();
      if (!p) {
        out.createDiv({ cls: "vt-adjust-note", text: t("goal.adjust.chat.failed") });
        return;
      }
      input.value = "";
      showProposal(out, p);
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) void submit();
    });
  };
  const showProposal = (out: HTMLElement, p: AdjustProposal) => {
    const card = out.createDiv({ cls: "vt-adjust-card" });
    if (p.reply) card.createDiv({ cls: "vt-adjust-reply", text: p.reply });
    if (!p.changes.length) {
      card.createDiv({ cls: "vt-adjust-note", text: t("goal.adjust.chat.noChange") });
      return;
    }
    for (const c of p.changes) {
      const box = card.createDiv({ cls: "vt-adjust-change" });
      box.createDiv({ cls: "vt-adjust-stage", text: deps.stageName?.(c.stageId) ?? `${t("goal.adjust.chat.stage")} ${c.stageId}` });
      for (const line of changeLines(c)) box.createDiv({ cls: "vt-adjust-line", text: line });
    }
    const row = card.createDiv({ cls: "vt-adjust-actions" });
    learnButton(row, {
      label: t("goal.adjust.chat.yes"),
      cta: true,
      onClick: () => {
        const r = deps.apply(deps.goalId(), p.changes);
        out.empty();
        out.createDiv({ cls: "vt-adjust-note", text: r.ok ? t("goal.adjust.chat.applied") : t("goal.adjust.chat.nothing") });
        if (r.ok) deps.onApplied();
      },
    });
    learnButton(row, { label: t("goal.adjust.chat.no"), ghost: true, onClick: () => out.empty() });
  };
  render();
  return { refresh: render };
}
