import { Modal, type App } from "obsidian";
import { estimateKnown, tierSize, PLACEMENT_TIERS, type PlacementAnswer, type PlacementResult } from "../../core/learner/placement";
import { learnButton } from "../blocks/learnUi";
import { answer, answeredCount, currentItem, finish, startPlacement, type PlacementState } from "./placementModel";

// 規劃書 18 起點檢測: ~3 minutes of 認得／不確定／不認得 on sampled words plus
// one self-rating per grammar route. Not an exam; stop whenever. The result is
// saved before onDone fires, also when the dialog is just closed.

export interface PlacementDeps {
  inList(word: string): boolean;
  save(result: PlacementResult): void;
  random?: () => number;
  now?: () => Date;
}

// TODO(i18n): move into zh-TW/en on integration.
const L = {
  title: "先看看你現在的程度",
  intro: "大約 3 分鐘，不是考試。不用猜，不確定就按「不確定」；想停隨時可以結束。",
  wordQ: "這個字你認得嗎？",
  wordNote: "「認得」的字會記起來，不會放進單字卡。",
  grammarQ: "這個句型你的感覺是？",
  grammarNote: "只是給我排階段時參考，不算學會。",
  wordOpts: { known: "認得", unsure: "不確定", unknown: "不認得" },
  grammarOpts: { known: "會用", unsure: "看得懂", unknown: "沒看過" },
  progress: (i: number, n: number) => `${i} / ${n}`,
  wordStage: (tier: string) => `單字 ${tier}`,
  grammarStage: "句型",
  stop: "先到這裡，結束",
  doneTitle: "好了，辛苦了",
  doneLead: "依你答的部分，大概的狀況是：",
  tierLine: (tier: string, n: number, total: number) => `${tier}：約認得 ${n} 個字（共 ${total} 個）`,
  noVocab: "這次沒有做單字。",
  next: "好，接著排階段",
} as const;

export class PlacementModal extends Modal {
  private state: PlacementState;
  private result: PlacementResult | null = null;
  private notified = false;
  private nowFn: () => Date;

  constructor(
    app: App,
    private deps: PlacementDeps,
    private onDone: (r: PlacementResult) => void
  ) {
    super(app);
    this.nowFn = deps.now ?? (() => new Date());
    this.state = startPlacement({ random: deps.random ?? Math.random, inList: (w) => deps.inList(w.toLowerCase()) });
  }

  onOpen(): void {
    this.modalEl.addClass("vt-placement-modal");
    this.titleEl.setText(L.title);
    const keys: [string, PlacementAnswer][] = [["1", "known"], ["2", "unsure"], ["3", "unknown"]];
    for (const [key, a] of keys) {
      this.scope.register([], key, () => {
        if (!this.result) this.pick(a);
        return false;
      });
    }
    this.draw();
  }

  onClose(): void {
    // Closing counts as ending early: keep what was answered.
    this.conclude();
    if (this.result && !this.notified) {
      this.notified = true;
      this.onDone(this.result);
    }
    this.contentEl.empty();
  }

  // Save once, with whatever was answered. Nothing answered, nothing saved.
  private conclude(): void {
    if (this.result || answeredCount(this.state) === 0) return;
    const r = finish(this.state, this.nowFn());
    this.deps.save(r);
    this.result = r;
  }

  private pick(a: PlacementAnswer): void {
    this.state = answer(this.state, a);
    if (currentItem(this.state).kind === "done") this.conclude();
    this.draw();
  }

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("vt", "vt-placement");
    const item = currentItem(this.state);
    if (item.kind === "done" || this.result) return this.drawDone(el);

    el.createDiv({ cls: "vt-placement-intro", text: L.intro });
    const head = el.createDiv({ cls: "vt-placement-head" });
    head.createSpan({ cls: "vt-placement-stage", text: item.kind === "word" ? L.wordStage(item.tier) : `${L.grammarStage}・${item.routeTitle}` });
    head.createSpan({ cls: "vt-placement-count", text: L.progress(item.index, item.of) });
    const bar = el.createDiv({ cls: "vt-placement-bar" });
    bar.createDiv({ cls: "vt-placement-bar-fill" }).style.width = `${Math.round((item.index / item.of) * 100)}%`;

    const card = el.createDiv({ cls: "vt-placement-card" });
    let opts: Record<PlacementAnswer, string>;
    if (item.kind === "word") {
      card.createDiv({ cls: "vt-placement-q", text: L.wordQ });
      card.createDiv({ cls: "vt-placement-word", text: item.word });
      card.createDiv({ cls: "vt-placement-note", text: L.wordNote });
      opts = L.wordOpts;
    } else {
      card.createDiv({ cls: "vt-placement-q", text: L.grammarQ });
      card.createDiv({ cls: "vt-placement-gtitle", text: item.title });
      for (const ex of item.examples) card.createDiv({ cls: "vt-placement-example", text: ex });
      card.createDiv({ cls: "vt-placement-note", text: L.grammarNote });
      opts = L.grammarOpts;
    }
    const row = el.createDiv({ cls: "vt-placement-opts" });
    (["known", "unsure", "unknown"] as const).forEach((a, i) => {
      const b = row.createEl("button", { cls: `vt-placement-opt is-${a}`, attr: { type: "button" } });
      b.createSpan({ cls: "vt-placement-key", text: String(i + 1) });
      b.createSpan({ text: opts[a] });
      b.addEventListener("click", () => this.pick(a));
    });

    const foot = el.createDiv({ cls: "vt-placement-foot" });
    learnButton(foot, { label: L.stop, ghost: true, onClick: () => this.stopEarly() });
  }

  private stopEarly(): void {
    this.conclude();
    if (this.result) this.draw();
    else this.close();
  }

  private drawDone(el: HTMLElement): void {
    const r = this.result!;
    el.createDiv({ cls: "vt-placement-done-title", text: L.doneTitle });
    el.createDiv({ cls: "vt-placement-intro", text: L.doneLead });
    const est = estimateKnown(r);
    const list = el.createDiv({ cls: "vt-placement-summary" });
    const tiers = PLACEMENT_TIERS.filter((t) => est[t] !== undefined);
    if (tiers.length === 0) list.createDiv({ text: L.noVocab });
    for (const t of tiers) list.createDiv({ cls: "vt-placement-tier", text: L.tierLine(t, est[t] ?? 0, tierSize(t)) });
    const foot = el.createDiv({ cls: "vt-placement-foot" });
    learnButton(foot, {
      label: L.next,
      cta: true,
      onClick: () => {
        if (!this.notified) {
          this.notified = true;
          this.onDone(r);
        }
        this.close();
      },
    });
  }
}
