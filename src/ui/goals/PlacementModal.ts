import { Modal, type App } from "obsidian";
import { t } from "../../core/i18n";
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
    this.titleEl.setText(t("placement.title"));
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

    el.createDiv({ cls: "vt-placement-intro", text: t("placement.intro") });
    const head = el.createDiv({ cls: "vt-placement-head" });
    head.createSpan({ cls: "vt-placement-stage", text: item.kind === "word" ? t("placement.wordStage", { tier: item.tier }) : `${t("placement.grammarStage")}・${item.routeTitle}` });
    head.createSpan({ cls: "vt-placement-count", text: `${item.index} / ${item.of}` });
    const bar = el.createDiv({ cls: "vt-placement-bar" });
    bar.createDiv({ cls: "vt-placement-bar-fill" }).style.width = `${Math.round((item.index / item.of) * 100)}%`;

    const card = el.createDiv({ cls: "vt-placement-card" });
    let opts: Record<PlacementAnswer, string>;
    if (item.kind === "word") {
      card.createDiv({ cls: "vt-placement-q", text: t("placement.wordQ") });
      card.createDiv({ cls: "vt-placement-word", text: item.word });
      card.createDiv({ cls: "vt-placement-note", text: t("placement.wordNote") });
      opts = { known: t("placement.opt.word.known"), unsure: t("placement.opt.word.unsure"), unknown: t("placement.opt.word.unknown") };
    } else {
      card.createDiv({ cls: "vt-placement-q", text: t("placement.grammarQ") });
      card.createDiv({ cls: "vt-placement-gtitle", text: item.title });
      for (const ex of item.examples) card.createDiv({ cls: "vt-placement-example", text: ex });
      card.createDiv({ cls: "vt-placement-note", text: t("placement.grammarNote") });
      opts = { known: t("placement.opt.grammar.known"), unsure: t("placement.opt.grammar.unsure"), unknown: t("placement.opt.grammar.unknown") };
    }
    const row = el.createDiv({ cls: "vt-placement-opts" });
    (["known", "unsure", "unknown"] as const).forEach((a, i) => {
      const b = row.createEl("button", { cls: `vt-placement-opt is-${a}`, attr: { type: "button" } });
      b.createSpan({ cls: "vt-placement-key", text: String(i + 1) });
      b.createSpan({ text: opts[a] });
      b.addEventListener("click", () => this.pick(a));
    });

    const foot = el.createDiv({ cls: "vt-placement-foot" });
    learnButton(foot, { label: t("placement.stop"), ghost: true, onClick: () => this.stopEarly() });
  }

  private stopEarly(): void {
    this.conclude();
    if (this.result) this.draw();
    else this.close();
  }

  private drawDone(el: HTMLElement): void {
    const r = this.result!;
    el.createDiv({ cls: "vt-placement-done-title", text: t("placement.doneTitle") });
    el.createDiv({ cls: "vt-placement-intro", text: t("placement.doneLead") });
    const est = estimateKnown(r);
    const list = el.createDiv({ cls: "vt-placement-summary" });
    const tiers = PLACEMENT_TIERS.filter((x) => est[x] !== undefined);
    if (tiers.length === 0) list.createDiv({ text: t("placement.noVocab") });
    for (const tt of tiers) list.createDiv({ cls: "vt-placement-tier", text: t("placement.tierLine", { tier: tt, n: est[tt] ?? 0, total: tierSize(tt) }) });
    const foot = el.createDiv({ cls: "vt-placement-foot" });
    learnButton(foot, {
      label: t("placement.next"),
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
