import { Component, type App } from "obsidian";
import { t } from "../../core/i18n";
import type { NavTarget } from "../../core/buddy/navTargets";
import type { QuestionRef, TurnContext } from "../../core/model/thread";
import type { AiService } from "../../services/ai/AiService";
import type { ThreadService } from "../../services/threads/ThreadService";
import { buddyCustom } from "../../services/ai/tasks/buddy";
import { ChatPanel, createChatUiState, type ChatSend } from "../chat/ChatPanel";
import type { SelectionTracker } from "../chat/SelectionTracker";
import { renderStageBar, type StageBarView } from "./stageBar";
import { buddyTurnPreface, goToRow, questionCardModel } from "./turnDecor";
import type { PopoverBox } from "./orbModel";

// 規劃書 18 P2 §4.2: the small chat window the orb opens (a bottom sheet on
// mobile). The same Buddy conversation as the Buddy page.

const QUICK = [
  { taskId: "buddy.q.extend", key: "buddy.orb.q.extend" },
  { taskId: "buddy.q.why", key: "buddy.orb.q.why" },
  { taskId: "buddy.q.more", key: "buddy.orb.q.more" },
  { taskId: "buddy.q.common", key: "buddy.orb.q.common" },
] as const;

export type OrbChatState = ReturnType<typeof createChatUiState>;

export interface OrbPopoverOptions {
  app: App;
  threads: ThreadService;
  ai: AiService;
  selection: SelectionTracker;
  threadId: string;
  chatState: OrbChatState;
  question(): QuestionRef | undefined;
  page(): string | undefined;
  goals(): { goalId: string; stageId?: string }[];
  stageBar(): StageBarView;
  navTargets(): readonly NavTarget[];
  go(id: string): void;
  ask(threadId: string, req: { taskId: string; question?: string; ctx: TurnContext }): Promise<unknown>;
  openSettings(): void;
  onExpand(): void;
  onClose(): void;
}

export class OrbPopover extends Component {
  readonly el: HTMLElement;
  private barEl!: HTMLElement;
  private cardEl!: HTMLElement;
  private chatHost!: HTMLElement;

  constructor(private o: OrbPopoverOptions) {
    super();
    this.el = createDiv({ cls: "vt vt-orb-pop", attr: { role: "dialog", "aria-label": t("buddy.orb.title") } });
  }

  onload(): void {
    document.body.appendChild(this.el);
    this.register(() => this.el.remove());
    const head = this.el.createDiv({ cls: "vt-orb-pop-head" });
    head.createSpan({ cls: "vt-orb-av", text: "B" });
    head.createEl("b", { text: t("buddy.orb.title") });
    const expand = head.createEl("button", { cls: "vt-orb-icon-btn", text: t("buddy.orb.expand"), attr: { type: "button" } });
    expand.addEventListener("click", () => this.o.onExpand());
    const close = head.createEl("button", { cls: "vt-orb-icon-btn", text: "✕", attr: { type: "button", "aria-label": t("buddy.orb.close") } });
    close.addEventListener("click", () => this.o.onClose());
    this.barEl = this.el.createDiv();
    this.cardEl = this.el.createDiv({ cls: "vt-orb-card-host" });
    this.chatHost = this.el.createDiv({ cls: "vt-orb-chat" });
    this.refresh();
    this.addChild(
      new ChatPanel(this.chatHost, {
        app: this.o.app,
        threads: this.o.threads,
        ai: this.o.ai,
        selection: this.o.selection,
        threadId: this.o.threadId,
        surface: "buddy",
        customTaskId: buddyCustom.id,
        sourcePath: "",
        quickTasks: () => [],
        attachSelection: false,
        placeholder: t("buddy.orb.placeholder"),
        state: this.o.chatState,
        send: (req) => this.send(req),
        retry: (turnId) => this.o.threads.retryBuddy(this.o.threadId, turnId),
        turnPreface: (turn) => buddyTurnPreface(turn),
        turnFooter: (turn) => goToRow(turn, { targets: () => this.o.navTargets(), go: (id) => this.o.go(id) }),
        onOpenSettings: () => this.o.openSettings(),
      })
    );
  }

  place(box: PopoverBox): void {
    const s = this.el.style;
    s.left = `${box.left}px`;
    s.top = `${box.top}px`;
    s.width = `${box.width}px`;
    s.height = `${box.height}px`;
    this.el.toggleClass("is-sheet", box.sheet);
  }

  // Re-draw the stage bar and the question card (the practice page moved on).
  refresh(): void {
    renderStageBar(this.barEl, this.o.stageBar(), { go: (id) => this.o.go(id), openSettings: () => this.o.openSettings() });
    this.renderCard(this.o.question());
  }

  private renderCard(q: QuestionRef | undefined): void {
    this.cardEl.empty();
    if (!q) return;
    const m = questionCardModel(q);
    const card = this.cardEl.createDiv({ cls: "vt-orb-card" });
    const top = card.createDiv({ cls: "vt-orb-card-top" });
    top.createSpan({ text: t("buddy.orb.about") });
    top.createSpan({ text: [m.tag, m.status].filter(Boolean).join(" · ") });
    const body = card.createDiv({ cls: "vt-orb-card-q", text: m.text });
    if (m.result?.given) body.createDiv({ cls: "vt-orb-card-sub", text: `${m.result.given}${m.result.correct === false && m.result.answer ? ` → ${m.result.answer}` : ""}` });
    const chips = card.createDiv({ cls: "vt-orb-chips" });
    for (const c of QUICK) {
      const text = t(c.key);
      const b = chips.createEl("button", { cls: "vt-orb-chip", text, attr: { type: "button" } });
      b.addEventListener("click", () => void this.send({ taskId: c.taskId, question: text }));
    }
  }

  private async send(req: ChatSend): Promise<void> {
    const question = this.o.question();
    const ctx: TurnContext = { via: "orb", page: this.o.page(), goals: this.o.goals() };
    if (question) ctx.question = question;
    await this.o.ask(this.o.threadId, { taskId: req.taskId, question: req.question, ctx });
  }
}
