import type { AdjustApply, AdjustChange, AdjustProposal } from "../../services/goals/GoalAdjust";
import { learnButton } from "../blocks/learnUi";

// 規劃書 18 P3 §6 跟 Buddy 改目標: one input under the goal preview's stages.
// Buddy answers with a proposal card; nothing changes until 「好」.
// i18n: integration.

const L = {
  placeholder: "跟 Buddy 說說想怎麼調，例如：Stage 2 太重了",
  send: "送出",
  thinking: "Buddy 正在想…",
  failed: "這次沒想出來，再說一次看看？",
  offline: "要先在設定裡開啟 AI，才能跟 Buddy 討論。",
  yes: "好",
  no: "先不要",
  noChange: "這次沒有要改的地方。",
  applied: "已經幫你改好了。",
  nothing: "那些階段已經開始了，先不動它們。",
  stage: "階段",
  title: "名稱",
  canDo: "學完能",
  days: (n: number) => `${n} 天`,
  addWords: "加字",
  removeWords: "拿掉",
  topics: "文法",
};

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
  if (c.title) out.push(`${L.title}：${c.title}`);
  if (c.canDo) out.push(`${L.canDo}：${c.canDo}`);
  if (c.days !== undefined) out.push(L.days(c.days));
  if (c.addWords?.length) out.push(`${L.addWords}：${c.addWords.join(", ")}`);
  if (c.removeWords?.length) out.push(`${L.removeWords}：${c.removeWords.join(", ")}`);
  if (c.topicIds?.length) out.push(`${L.topics}：${c.topicIds.join(", ")}`);
  return out;
}

export function mountAdjustChat(el: HTMLElement, deps: AdjustChatDeps): { refresh(): void } {
  el.addClass("vt-adjust");
  let busy = false;
  const render = () => {
    el.empty();
    if (!deps.ready()) {
      el.createDiv({ cls: "vt-adjust-note", text: L.offline });
      return;
    }
    const form = el.createDiv({ cls: "vt-adjust-form" });
    const input = form.createEl("input", { cls: "vt-adjust-input", attr: { type: "text", placeholder: L.placeholder } });
    const out = el.createDiv({ cls: "vt-adjust-out" });
    const send = learnButton(form, { label: L.send, onClick: () => void submit() });
    const submit = async () => {
      const say = input.value.trim();
      if (!say || busy) return;
      busy = true;
      send.disabled = true;
      out.empty();
      out.createDiv({ cls: "vt-adjust-note", text: L.thinking });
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
        out.createDiv({ cls: "vt-adjust-note", text: L.failed });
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
      card.createDiv({ cls: "vt-adjust-note", text: L.noChange });
      return;
    }
    for (const c of p.changes) {
      const box = card.createDiv({ cls: "vt-adjust-change" });
      box.createDiv({ cls: "vt-adjust-stage", text: deps.stageName?.(c.stageId) ?? `${L.stage} ${c.stageId}` });
      for (const line of changeLines(c)) box.createDiv({ cls: "vt-adjust-line", text: line });
    }
    const row = card.createDiv({ cls: "vt-adjust-actions" });
    learnButton(row, {
      label: L.yes,
      cta: true,
      onClick: () => {
        const r = deps.apply(deps.goalId(), p.changes);
        out.empty();
        out.createDiv({ cls: "vt-adjust-note", text: r.ok ? L.applied : L.nothing });
        if (r.ok) deps.onApplied();
      },
    });
    learnButton(row, { label: L.no, ghost: true, onClick: () => out.empty() });
  };
  render();
  return { refresh: render };
}
