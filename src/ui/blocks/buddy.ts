import { MarkdownRenderChild, setIcon, type MarkdownPostProcessorContext } from "obsidian";
import type VocabTrackerPlugin from "../../../main";
import { t } from "../../core/i18n";
import { liveTurns, type Thread } from "../../core/model/thread";
import { defaultExpandedKeys, groupByDay, isGroupCollapsed, localDay, shouldWarnNinth, tidiedUp, canTidyNow, todayCount, userQuestionCount, type DayGroup } from "../../core/learner/buddyGroups";
import { latestSuggestions, pickTwo } from "../../core/learner/buddySuggestions";
import type { QuickItem } from "../chat/quickTasks";
import { ROTATION_MS, rotationPaused, rotationWindow } from "../../core/learner/quickRotation";
import { buddyCustom, buddyGrammar, buddyPlan, buddyReading, buddyReview, buddyShare, buddyLevel, buddyWriting } from "../../services/ai/tasks/buddy";
import { BuddyNearFullModal } from "./BuddyNearFullModal";
import { isScrollableOverflow, SCROLLER_SELECTOR, shouldFollow, showSinkButton, SINK_RETRY_MS, sinkSearch } from "./scrollBottom";
import { buddyTurnPreface, goToRow } from "../buddy/turnDecor";
import { renderStageBar } from "../buddy/stageBar";
import { buddyPageHooks, latestEmoji } from "../buddy/pageHooks";
import { mountNotebook } from "../buddy/notebook";
import type { Turn } from "../../core/model/thread";
import { ChatPanel, createChatUiState, type ChatPanelOptions, type ChatSend } from "../chat/ChatPanel";
import { openPluginSettings } from "../kit/openSettings";
import { guardReadingClicks } from "./learnUi";

// ── vocab-buddy code block (規劃書 15 §7) ──
//
//   ```vocab-buddy
//   ```
//
// 學習夥伴: free conversation in a ChatPanel (surface "buddy"). A list of
// recent conversations sits above; each is its own thread (`buddy:<id>`).

const TITLE_CHARS = 30;
const WARN_KEY = "buddy-nearfull-day";

// 「第一個問題前 30 字」 — a quick-action question shows its button label.
export function buddyThreadTitle(thread: Thread): string {
  const first = liveTurns(thread).find((turn) => turn.role === "user");
  const text = (first?.question?.trim() || first?.content.trim() || "").replace(/\s+/g, " ");
  const chars = [...text];
  if (!chars.length) return t("buddy.untitled");
  return chars.length > TITLE_CHARS ? `${chars.slice(0, TITLE_CHARS).join("")}…` : text;
}

export function renderBuddy(
  plugin: VocabTrackerPlugin,
  _source: string,
  el: HTMLElement,
  ctx: MarkdownPostProcessorContext
): void {
  ctx.addChild(new BuddyBlock(el, plugin, ctx.sourcePath));
}

class BuddyBlock extends MarkdownRenderChild {
  private root!: HTMLElement;
  private listEl!: HTMLElement;
  private chatHost!: HTMLElement;
  // 分類欄的收合狀態（true = 收起），這個 block 存活期間記住。
  private groupOverrides = new Map<string, boolean>();
  // 快速按鈕輪替：第幾輪、滑鼠是否停在按鈕列。
  private round = 0;
  private hovering = false;
  // 建議話題：目前顯示的兩個，以及它們是從哪一組挑的。
  private listBtn!: HTMLButtonElement;
  private avatarEl!: HTMLElement;
  private stageEl!: HTMLElement;
  // 規劃書 18 P3: the 整理 tab (knowledge cards), mounted the first time it opens.
  private notebookEl!: HTMLElement;
  private notebook: { refresh(): void } | null = null;
  private archivedSeen = 0;
  private picked: string[] = [];
  private pickedFrom = "";
  private chat: ChatPanel | null = null;
  private chatState = createChatUiState();
  // The open conversation; an id nothing is stored under yet is a new one.
  private threadId = "";
  private disposed = false;

  constructor(
    containerEl: HTMLElement,
    private plugin: VocabTrackerPlugin,
    private sourcePath: string
  ) {
    super(containerEl);
  }

  onload(): void {
    this.containerEl.empty();
    this.root = this.containerEl.createDiv({ cls: ["vt", "vt-learn", "vt-buddy"] });
    guardReadingClicks(this, this.root);
    this.register(() => (this.disposed = true));

    const head = this.root.createDiv({ cls: "vt-buddy-head" });
    const title = head.createSpan({ cls: "vt-buddy-title" });
    this.avatarEl = title.createSpan({ cls: "vt-buddy-avatar" });
    this.renderAvatar();
    title.createSpan({ text: t("buddy.title") });
    const listBtn = (this.listBtn = head.createEl("button", { cls: "vt-chip vt-buddy-list-toggle", text: t("buddy.list"), attr: { type: "button" } }));
    listBtn.addEventListener("click", () => this.root.toggleClass("is-list-open", !this.root.hasClass("is-list-open")));
    const newBtn = head.createEl("button", { cls: "vt-chip vt-buddy-new", text: t("buddy.new") });
    newBtn.addEventListener("click", () => this.startNew());

    this.stageEl = this.root.createDiv({ cls: "vt-buddy-stage" });
    this.renderStage();

    const tabs = buddyPageHooks()?.notebook ? this.root.createDiv({ cls: "vt-buddy-tabs", attr: { role: "group" } }) : null;
    const body = this.root.createDiv({ cls: "vt-buddy-body" });
    this.chatHost = body.createDiv({ cls: "vt-buddy-chat" });
    this.listEl = body.createDiv({ cls: "vt-buddy-list" });
    this.notebookEl = this.root.createDiv({ cls: "vt-buddy-notebook" });
    if (tabs) this.setupTabs(tabs);

    this.registerDomEvent(this.chatHost, "mouseover", (e) => {
      this.hovering = e.target instanceof Element && !!e.target.closest(".vt-chat-quick");
    });
    this.registerDomEvent(this.chatHost, "mouseleave", () => (this.hovering = false));
    this.registerInterval(window.setInterval(() => this.rotateQuick(), ROTATION_MS));
    this.setupSink(0);

    // Only list changes matter here; the ChatPanel follows its own thread.
    this.register(this.plugin.threads.events.on("thread:upsert", (th) => {
      if (th.anchor.kind !== "buddy") return;
      this.renderList();
      this.renderStage();
      if (th.id === this.threadId) {
        this.renderAvatar();
        this.chat?.refreshQuick();
        if (this.root.hasClass("is-notebook")) this.notebook?.refresh();
        // Eight groups were tidied away: the page would be left on empty space.
        if (tidiedUp(this.archivedSeen, th.archivedCount)) this.scrollToEnd();
        this.archivedSeen = th.archivedCount ?? 0;
      }
    }));
    this.register(this.plugin.threads.events.on("threads:reloaded", () => {
      this.renderList();
      this.renderAvatar();
    }));
    this.onFollowEvents();

    void this.plugin.threads.ensureLoaded().then(() => {
      if (this.disposed) return;
      this.threadId = this.listed()[0]?.id ?? this.plugin.threads.newBuddyThreadId();
      this.renderList();
      this.renderAvatar();
      this.mountChat();
    });
  }

  private setupTabs(tabs: HTMLElement): void {
    const mk = (label: string, notebook: boolean) => {
      const b = tabs.createEl("button", { cls: "vt-buddy-tab", text: label, attr: { type: "button", "aria-pressed": String(notebook === this.root.hasClass("is-notebook")) } });
      b.addEventListener("click", () => {
        this.root.toggleClass("is-notebook", notebook);
        tabs.querySelectorAll("button").forEach((x, i) => x.setAttr("aria-pressed", String((i === 1) === notebook)));
        if (!notebook) return;
        const base = buddyPageHooks()?.notebook?.();
        if (!base) return;
        const deps = {
          ...base,
          tidy: {
            can: () => canTidyNow(this.plugin.threads.get(this.threadId)),
            run: () => this.plugin.threads.tidyBuddyNow(this.threadId),
          },
        };
        if (!this.notebook) this.notebook = mountNotebook(this.notebookEl, deps);
        else this.notebook.refresh();
      });
    };
    mk(t("buddy.notebook.tabChat"), false);
    mk(t("buddy.notebook.tabNotebook"), true);
    const learner = this.plugin.learner;
    if (!learner) return;
    const refresh = () => this.notebook?.refresh();
    this.register(learner.events.on("topicCard:change", refresh));
    this.register(learner.events.on("topicLog:change", refresh));
    this.register(learner.events.on("learner:reloaded", refresh));
    this.register(learner.events.on("care:change", () => this.renderStage()));
  }

  // 「B」 until the buddy has answered with an emoji; then the newest one.
  private renderAvatar(): void {
    this.avatarEl?.setText(latestEmoji(this.plugin.threads.get(this.threadId)) ?? t("buddy.avatar"));
  }

  // Goal + stage + 今天 3 件事. Redrawn with the list (every buddy thread
  // change); learner/goal changes show on the next one or on reopening.
  private renderStage(): void {
    const hooks = buddyPageHooks();
    if (!this.stageEl) return;
    this.stageEl.empty();
    this.stageEl.toggleClass("is-hidden", !hooks);
    if (!hooks) return;
    renderStageBar(this.stageEl, hooks.stageBar(), { go: (id) => hooks.go(id), openSettings: () => hooks.openSettings() });
  }

  // Conversations worth listing: not deleted, at least one live question.
  private listed(): Thread[] {
    return this.plugin.threads.buddyThreads().filter((th) => liveTurns(th).some((turn) => turn.role === "user"));
  }

  private open(id: string): void {
    if (id === this.threadId) return;
    this.threadId = id;
    this.notebook?.refresh();
    this.renderList();
    this.renderAvatar();
    this.mountChat();
  }

  private startNew(): void {
    // Already on an empty new conversation: nothing to start.
    if (!liveTurns(this.plugin.threads.get(this.threadId)).length) return;
    this.open(this.plugin.threads.newBuddyThreadId());
  }

  private renderList(): void {
    const el = this.listEl;
    el.empty();
    const now = new Date();
    const threads = this.listed();
    const byId = new Map(threads.map((th) => [th.id, th]));
    const today = todayCount(
      threads.map((th) => ({ startedAt: th.createdAt ?? th.updatedAt ?? "" })),
      now
    );
    const title = today > 0 ? t("buddy.listToday", { n: today }) : t("buddy.list");
    this.listBtn.setText(title);
    el.createDiv({ cls: "vt-buddy-list-title", text: title });
    const groups = groupByDay(
      threads.map((th) => ({ id: th.id, at: th.updatedAt ?? th.createdAt ?? "" })),
      now
    );
    const defaults = defaultExpandedKeys(groups, this.threadId, now);
    for (const g of groups) {
      const collapsed = isGroupCollapsed(g.key, this.groupOverrides, defaults);
      const heading = el.createDiv({ cls: "vt-buddy-group-head" });
      setIcon(heading.createSpan({ cls: "vt-buddy-group-arrow" }), collapsed ? "chevron-right" : "chevron-down");
      heading.createSpan({ cls: "vt-buddy-group-title", text: this.groupLabel(g) });
      heading.createSpan({ cls: "vt-buddy-group-count", text: String(g.ids.length) });
      heading.addEventListener("click", () => {
        this.groupOverrides.set(g.key, !collapsed);
        this.renderList();
      });
      if (collapsed) continue;
      for (const id of g.ids) {
        const th = byId.get(id);
        if (!th) continue;
        const row = el.createEl("button", { cls: "vt-buddy-item", attr: { type: "button" } });
        row.toggleClass("is-active", th.id === this.threadId);
        row.createSpan({ cls: "vt-buddy-item-title", text: buddyThreadTitle(th) });
        row.addEventListener("click", () => {
          this.root.removeClass("is-list-open");
          this.open(th.id);
        });
      }
    }
    el.toggleClass("is-empty", groups.length === 0);
  }

  private groupLabel(g: DayGroup): string {
    const label = g.label;
    if (label.kind === "today") return t("buddy.group.today");
    if (label.kind === "yesterday") return t("buddy.group.yesterday");
    return label.md;
  }

  // ── 快速按鈕：常駐「聊聊最近讀的」＋ 六題輪流兩個 ──

  private rotationPool(): string[] {
    return [buddyGrammar, buddyWriting, buddyReview, buddyLevel, buddyReading, buddyPlan].map((task) => task.id);
  }

  // 常駐「聊聊最近讀的」；其餘兩個：最新回答的建議話題（隨機），沒有就退回六個固定話題。
  private quickIds(): QuickItem[] {
    const pool = latestSuggestions(this.plugin.threads.get(this.threadId));
    if (!pool.length) return [buddyShare.id, ...rotationWindow(this.rotationPool(), this.round)];
    const sig = pool.join("|");
    if (sig !== this.pickedFrom) this.repick(pool);
    return [buddyShare.id, ...this.picked.map((text) => ({ text, taskId: buddyCustom.id, question: text }))];
  }

  private repick(pool: readonly string[]): void {
    this.pickedFrom = pool.join("|");
    this.picked = pickTwo(pool, this.picked, Math.random);
  }

  private rotateQuick(): void {
    if (this.disposed || !this.chat) return;
    const active = document.activeElement;
    const focused = active instanceof HTMLTextAreaElement && this.chatHost.contains(active);
    if (rotationPaused({ hovering: this.hovering, composerFocused: focused })) return;
    this.round++;
    const pool = latestSuggestions(this.plugin.threads.get(this.threadId));
    if (pool.length) this.repick(pool);
    this.chat.refreshQuick();
  }

  // ── 沉底按鈕：頁面不在最底時，右下角一顆圓形按鈕 ──

  // Runs once the block is attached and laid out (it isn't yet at onload).
  private afterLayout(fn: () => void, tries = 40): void {
    requestAnimationFrame(() => {
      if (this.disposed) return;
      if (this.root.isConnected && this.root.offsetHeight > 0) return fn();
      if (tries > 0) this.afterLayout(fn, tries - 1);
    });
  }

  // Once the chat has been redrawn, bring its last message into view.
  private scrollToEnd(): void {
    if (!liveTurns(this.plugin.threads.get(this.threadId)).length) return;
    this.afterLayout(() => requestAnimationFrame(() => this.chatEnd()?.scrollIntoView({ block: "end", behavior: "auto" })));
  }

  private chatEnd(): Element | null {
    return this.chatHost.querySelector(".vt-chat-controls") ?? this.chatHost.lastElementChild;
  }

  // How far the composer's bottom edge is below the visible area.
  private composerGap(): number {
    const end = this.chatEnd();
    if (!end) return 0;
    const view = this.findScroller()?.getBoundingClientRect().bottom ?? window.innerHeight;
    return end.getBoundingClientRect().bottom - view;
  }

  private findScroller(): HTMLElement | null {
    const hit = this.containerEl.closest<HTMLElement>(SCROLLER_SELECTOR);
    if (hit) return hit;
    for (let el = this.containerEl.parentElement; el; el = el.parentElement) {
      if (isScrollableOverflow(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }

  // 送出後捲到最底；回答時使用者還在底部附近就一路跟著捲，完成時再捲一次。
  private following = false;
  private awaitingTurn = false;

  private onFollowEvents(): void {
    const threads = this.plugin.threads;
    this.register(
      threads.events.on("thread:turn-delta", (d) => {
        if (d.threadId !== this.threadId || !this.following) return;
        if (!shouldFollow(this.composerGap())) {
          this.following = false;
          return;
        }
        this.chatEnd()?.scrollIntoView({ block: "end", behavior: "auto" });
      })
    );
    this.register(
      threads.events.on("thread:upsert", (th) => {
        if (th.id !== this.threadId) return;
        if (this.awaitingTurn) {
          this.awaitingTurn = false;
          this.scrollToEnd();
        } else if (this.following && !threads.isBusy(th.id)) {
          this.following = false;
          this.scrollToEnd();
        }
      })
    );
  }

  // The container isn't there yet at onload (the block is not attached), so look again a few times.
  private setupSink(attempt: number): void {
    if (this.disposed) return;
    const scroller = this.findScroller();
    const next = sinkSearch(!!scroller, attempt);
    if (next === "retry") {
      this.registerInterval(window.setTimeout(() => this.setupSink(attempt + 1), SINK_RETRY_MS));
      return;
    }
    if (!scroller) return;
    const btn = document.body.createEl("button", {
      cls: "vt vt-buddy-sink clickable-icon",
      attr: { type: "button", "aria-label": t("buddy.sink") },
    });
    setIcon(btn, "arrow-down");
    btn.hide();
    btn.addEventListener("click", () => scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }));
    const update = () => {
      const rect = scroller.getBoundingClientRect();
      const visible = this.root.isConnected && rect.width > 0 && rect.height > 0;
      if (!visible || !showSinkButton(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight)) return btn.hide();
      btn.style.right = `${Math.max(8, window.innerWidth - rect.right + 16)}px`;
      btn.style.bottom = `${Math.max(8, window.innerHeight - rect.bottom + 16)}px`;
      btn.show();
    };
    this.registerDomEvent(scroller, "scroll", update);
    this.registerDomEvent(window, "resize", update);
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    observer.observe(this.root);
    this.register(() => {
      observer.disconnect();
      btn.remove();
    });
    update();
  }

  private mountChat(): void {
    if (this.chat) this.removeChild(this.chat);
    this.chatHost.empty();
    const opts: ChatPanelOptions = {
      app: this.plugin.app,
      threads: this.plugin.threads,
      ai: this.plugin.ai,
      selection: this.plugin.selection,
      threadId: this.threadId,
      surface: "buddy",
      customTaskId: buddyCustom.id,
      sourcePath: this.sourcePath,
      quickTasks: () => this.quickIds(),
      attachSelection: false,
      placeholder: t("buddy.placeholder"),
      state: this.chatState,
      send: (req) => this.send(req),
      retry: (turnId) => this.plugin.threads.retryBuddy(this.threadId, turnId),
      turnPreface: (turn) => buddyTurnPreface(turn),
      turnFooter: (turn) => this.turnFooter(turn),
      onOpenSettings: () => openPluginSettings(this.plugin.app, this.plugin.manifest.id),
    };
    this.chat = this.addChild(new ChatPanel(this.chatHost, opts));
    this.archivedSeen = this.plugin.threads.get(this.threadId)?.archivedCount ?? 0;
    this.scrollToEnd();
  }

  // 第 9 則問題送出時提示一次「再一則就存檔」，一天一次。
  private maybeWarnNinth(): void {
    const number = userQuestionCount(this.plugin.threads.get(this.threadId)) + 1;
    const today = localDay(new Date());
    if (!shouldWarnNinth(number, this.plugin.device.get(WARN_KEY), today)) return;
    this.plugin.device.set(WARN_KEY, today);
    new BuddyNearFullModal(this.plugin.app).open();
  }

  // 〔帶你去〕 buttons and the 喜歡／少一點 vote under an answer.
  private turnFooter(turn: Turn): HTMLElement | null {
    const hooks = buddyPageHooks();
    if (!hooks) return null;
    const go = goToRow(turn, { targets: () => hooks.navTargets(), go: (id) => hooks.go(id) });
    const vote = turn.role === "assistant" && turn.status === "done" && turn.surprise ? this.voteRow(turn) : null;
    if (!go && !vote) return null;
    const wrap = createDiv({ cls: "vt-buddy-footer" });
    if (go) wrap.appendChild(go);
    if (vote) wrap.appendChild(vote);
    return wrap;
  }

  private voteRow(turn: Turn): HTMLElement {
    const row = createDiv({ cls: "vt-buddy-vote" });
    const btns = new Map<"like" | "less", HTMLButtonElement>();
    for (const [verdict, label] of [["like", t("buddy.surprise.like")], ["less", t("buddy.surprise.less")]] as const) {
      const b = row.createEl("button", { cls: "vt-buddy-vote-btn", text: label, attr: { type: "button" } });
      btns.set(verdict, b);
      b.toggleClass("is-picked", turn.surpriseVerdict === verdict);
      b.addEventListener("click", () => {
        buddyPageHooks()?.voteSurprise(this.threadId, turn.id, verdict);
        for (const [v, el] of btns) el.toggleClass("is-picked", v === verdict);
      });
    }
    return row;
  }

  private async send(req: ChatSend): Promise<void> {
    let { question } = req;
    // 一起看看我寫的: the English pasted into the composer is the text to
    // look at (quick actions don't carry the draft), then the draft is spent.
    if (req.taskId === buddyReview.id && !question) {
      const draft = this.chatState.drafts.get(this.threadId)?.trim();
      if (draft) {
        question = draft;
        this.chatState.drafts.delete(this.threadId);
        this.mountChat();
      }
    }
    this.maybeWarnNinth();
    this.following = true;
    this.awaitingTurn = true;
    await this.plugin.threads.askBuddy(this.threadId, { taskId: req.taskId, question, ctx: { via: "page", page: "buddy" } });
  }
}
