import { Component, type App, type WorkspaceLeaf } from "obsidian";
import { t } from "../../core/i18n";
import type { OrbPage } from "../../core/buddy/orbPage";
import type { NavTarget } from "../../core/buddy/navTargets";
import type { TurnContext } from "../../core/model/thread";
import type { AiService } from "../../services/ai/AiService";
import type { ThreadService } from "../../services/threads/ThreadService";
import type { SelectionTracker } from "../chat/SelectionTracker";
import { createChatUiState } from "../chat/ChatPanel";
import { clampDrag, CLICK_SLOP, badgeCount, orbFace, orbKey, ORB_SIZE, parseOrbPos, placeOrb, popoverPlacement, serializeOrbPos, snapPosition, type OrbPos } from "./orbModel";
import { OrbPopover } from "./OrbPopover";
import { currentQuestion, onQuestionChange } from "./questionRegistry";
import type { StageBarView } from "./stageBar";

// 規劃書 18 P2 §4.2: the floating Buddy orb on practice pages — drag it to
// either edge, click it to open a small chat. Main window only (popout
// windows are not handled yet).

const BADGE_REFRESH_MS = 60_000;

export interface OrbDeps {
  app: App;
  enabled(): boolean;
  scope(leaf: WorkspaceLeaf | null): { show: boolean; page?: OrbPage };
  threads: ThreadService;
  ai: AiService;
  selection: SelectionTracker;
  currentThreadId(): string;
  ask(threadId: string, req: { taskId: string; question?: string; ctx: TurnContext }): Promise<unknown>;
  stageBar(): StageBarView;
  navTargets(): readonly NavTarget[];
  go(id: string): void;
  openBuddyPage(threadId: string): void;
  openSettings(): void;
  activeGoals(): { goalId: string; stageId?: string }[];
  memory: { get(key: string): string | null; set(key: string, value: string): void };
  isMobile(): boolean;
}

export class BuddyOrb extends Component {
  private el!: HTMLButtonElement;
  private faceEl!: HTMLElement;
  private dotEl!: HTMLElement;
  private pos: OrbPos;
  private leaf: WorkspaceLeaf | null = null;
  private page: OrbPage | undefined;
  private shown = false;
  private pop: OrbPopover | null = null;
  private chatState = createChatUiState();

  constructor(private deps: OrbDeps) {
    super();
    this.pos = parseOrbPos(deps.memory.get(orbKey(deps.isMobile())));
  }

  onload(): void {
    this.el = document.body.createEl("button", { cls: "vt vt-orb", attr: { type: "button", "aria-label": t("buddy.orb.title") } });
    this.faceEl = this.el.createSpan({ cls: "vt-orb-face", text: "B" });
    this.dotEl = this.el.createSpan({ cls: "vt-orb-dot" });
    this.el.hide();
    this.register(() => this.el.remove());
    this.bindDrag();

    const ws = this.deps.app.workspace;
    const refresh = () => this.refresh();
    this.registerEvent(ws.on("active-leaf-change", refresh));
    this.registerEvent(ws.on("layout-change", refresh));
    this.registerEvent(ws.on("file-open", refresh));
    this.registerDomEvent(window, "resize", () => this.layout());
    this.register(onQuestionChange(() => this.onQuestion()));
    const events = this.deps.threads.events;
    this.register(events.on("thread:upsert", () => this.refreshFace()));
    this.registerInterval(window.setInterval(() => this.refreshBadge(), BADGE_REFRESH_MS));
    this.registerDomEvent(document, "keydown", (e) => {
      if (e.key === "Escape" && this.pop) this.closePop();
    });
    this.registerDomEvent(document, "pointerdown", (e) => {
      if (!this.pop || this.deps.isMobile()) return;
      const target = e.target as Node | null;
      if (target && (this.pop.el.contains(target) || this.el.contains(target))) return;
      this.closePop();
    });
    refresh();
  }

  onunload(): void {
    this.closePop();
  }

  // The leaf the learner is working in; a non-plugin sidebar leaf (file
  // explorer, outline) doesn't take the orb away.
  private pickLeaf(): WorkspaceLeaf | null {
    const ws = this.deps.app.workspace;
    const active = ws.activeLeaf ?? null;
    if (active && this.deps.scope(active).show) return active;
    const main = ws.getMostRecentLeaf(ws.rootSplit);
    if (active && main && active.getRoot() !== ws.rootSplit) return main;
    return active ?? main;
  }

  private refresh(): void {
    const leaf = this.pickLeaf();
    const s = this.deps.enabled() ? this.deps.scope(leaf) : { show: false };
    this.leaf = leaf;
    const prevKey = this.page?.key;
    this.page = "page" in s ? s.page : undefined;
    // A different page is a fresh conversation view: close the open popover.
    if (this.pop && prevKey !== this.page?.key) this.closePop();
    this.shown = s.show;
    if (!this.shown) {
      this.closePop();
      this.el.hide();
      return;
    }
    this.el.show();
    this.layout();
    this.refreshFace();
    this.refreshBadge();
  }

  private refreshFace(): void {
    if (!this.shown) return;
    const th = this.deps.threads.get(this.deps.currentThreadId());
    this.faceEl.setText(orbFace(th));
  }

  private refreshBadge(): void {
    if (!this.shown) return;
    const n = badgeCount(this.deps.stageBar().today);
    this.dotEl.setText(String(n));
    this.dotEl.toggle(n > 0);
  }

  private onQuestion(): void {
    if (!this.shown) return;
    this.pop?.refresh();
    this.refreshBadge();
  }

  private layout(): void {
    const { innerWidth: w, innerHeight: h } = window;
    const at = placeOrb(this.pos, w, h, ORB_SIZE, this.deps.isMobile());
    this.el.style.left = `${at.left}px`;
    this.el.style.top = `${at.top}px`;
    this.placePop();
  }

  private bindDrag(): void {
    let drag: { x: number; y: number; l: number; t: number; moved: boolean } | null = null;
    this.el.addEventListener("pointerdown", (e) => {
      this.el.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, l: this.el.offsetLeft, t: this.el.offsetTop, moved: false };
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      drag.moved = true;
      this.el.addClass("is-dragging");
      const at = clampDrag(drag.l + dx, drag.t + dy, window.innerWidth, window.innerHeight, ORB_SIZE, this.deps.isMobile());
      this.el.style.left = `${at.left}px`;
      this.el.style.top = `${at.top}px`;
    });
    const end = (cancel: boolean) => {
      if (!drag) return;
      const { moved } = drag;
      drag = null;
      this.el.removeClass("is-dragging");
      if (moved) {
        const mobile = this.deps.isMobile();
        this.pos = snapPosition(this.el.offsetLeft, this.el.offsetTop, window.innerWidth, window.innerHeight, ORB_SIZE, mobile);
        this.deps.memory.set(orbKey(mobile), serializeOrbPos(this.pos));
        this.layout();
      } else if (!cancel) this.togglePop();
    };
    this.el.addEventListener("pointerup", () => end(false));
    this.el.addEventListener("pointercancel", () => end(true));
  }

  private togglePop(): void {
    if (this.pop) return this.closePop();
    const threadId = this.deps.currentThreadId();
    const pop = new OrbPopover({
      app: this.deps.app,
      threads: this.deps.threads,
      ai: this.deps.ai,
      selection: this.deps.selection,
      threadId,
      chatState: this.chatState,
      question: () => (this.leaf ? currentQuestion(this.leaf.view.containerEl) : undefined),
      page: () => this.page,
      goals: () => this.deps.activeGoals(),
      stageBar: () => this.deps.stageBar(),
      navTargets: () => this.deps.navTargets(),
      go: (id) => this.deps.go(id),
      ask: (id, req) => this.deps.ask(id, req),
      openSettings: () => this.deps.openSettings(),
      onExpand: () => {
        this.closePop();
        this.deps.openBuddyPage(threadId);
      },
      onClose: () => this.closePop(),
    });
    this.pop = this.addChild(pop);
    this.placePop();
    this.el.addClass("is-open");
  }

  private placePop(): void {
    if (!this.pop) return;
    const box = popoverPlacement(
      { left: this.el.offsetLeft, top: this.el.offsetTop, size: ORB_SIZE, side: this.pos.side },
      window.innerWidth,
      window.innerHeight,
      this.deps.isMobile()
    );
    this.pop.place(box);
  }

  private closePop(): void {
    if (!this.pop) return;
    this.removeChild(this.pop);
    this.pop = null;
    this.el?.removeClass("is-open");
  }
}
