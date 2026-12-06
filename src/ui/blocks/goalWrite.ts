import { MarkdownRenderChild, Notice, type MarkdownPostProcessorContext } from "obsidian";
import { t } from "../../core/i18n";
import { countWords, extractWork, latestGrade } from "../../core/goals/write";
import type { SubmitResult } from "../../services/goals/GoalWriteService";
import { guardReadingClicks, learnButton } from "./learnUi";

// ── vocab-goal-write code block (規劃書 17 M3 §2.6) ──
//
//   ```vocab-goal-write
//   goal: <goalId>
//   ```
//
// Sits at the top of a goal's writing note: word count of 「## 我的作品」, the
// 交卷 button, the newest score and a 「回去練這個」 button for each topic
// that went wrong. The graded result itself is written into 「## 批改紀錄」
// (GoalWriteService); this block only reads the note.

export interface GoalWriteBlockDeps {
  read(path: string): Promise<string | null>;
  submit(path: string): Promise<SubmitResult>;
  isBusy(path: string): boolean;
  onChange(cb: () => void): () => void;
  // The note changed on disk (debounced by the caller's host).
  onNoteModified(path: string, cb: () => void): () => void;
  aiReady(): boolean;
  topicTitle(id: string): string | undefined;
  // 回去練這個: the grammar filter on this topic + the practice hub.
  practice(topicId: string): void;
}

const MODIFY_DEBOUNCE_MS = 600;

export function renderGoalWrite(
  deps: GoalWriteBlockDeps,
  _source: string,
  el: HTMLElement,
  ctx: MarkdownPostProcessorContext
): void {
  ctx.addChild(new GoalWriteBlock(el, deps, ctx.sourcePath));
}

class GoalWriteBlock extends MarkdownRenderChild {
  private root!: HTMLElement;
  private alive = true;
  private timer: number | undefined;
  private seq = 0;

  constructor(
    containerEl: HTMLElement,
    private deps: GoalWriteBlockDeps,
    private path: string
  ) {
    super(containerEl);
  }

  onload(): void {
    this.containerEl.empty();
    this.root = this.containerEl.createDiv({ cls: ["vt", "vt-learn", "vt-gr", "vt-gw"] });
    guardReadingClicks(this, this.root);
    this.register(() => {
      this.alive = false;
      window.clearTimeout(this.timer);
    });
    this.register(this.deps.onChange(() => void this.render()));
    this.register(
      this.deps.onNoteModified(this.path, () => {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => void this.render(), MODIFY_DEBOUNCE_MS);
      })
    );
    void this.render();
  }

  private async render(): Promise<void> {
    const seq = ++this.seq;
    const text = await this.deps.read(this.path);
    if (!this.alive || seq !== this.seq) return;
    this.root.empty();
    if (text === null) {
      this.root.createDiv({ cls: "vt-gr-empty", text: t("goal.write.noNote") });
      return;
    }
    const work = extractWork(text);
    const busy = this.deps.isBusy(this.path);
    const bar = this.root.createDiv({ cls: "vt-gw-bar" });
    bar.createSpan({ cls: "vt-gr-small vt-gw-count", text: t("goal.write.words", { n: countWords(work) }) });
    const submit = learnButton(bar, {
      label: busy ? t("goal.write.submitting") : t("goal.write.submit"),
      icon: busy ? "loader" : "send",
      cta: true,
      onClick: () => void this.onSubmit(),
    });
    // The reason it can't be pressed, in words, under the button.
    const reason = busy ? "" : !this.deps.aiReady() ? t("goal.write.noAi") : !work ? t("goal.write.empty") : "";
    submit.disabled = busy || !!reason;
    if (busy) submit.setAttribute("aria-busy", "true");
    if (reason) this.root.createDiv({ cls: "vt-gr-small vt-gw-reason", text: reason });

    const latest = latestGrade(text);
    if (!latest) return;
    this.root.createDiv({
      cls: "vt-gw-latest",
      text: t("goal.write.latest", { n: latest.no, score: latest.score, stamp: latest.stamp }),
    });
    if (!latest.weak.length) return;
    const practice = this.root.createDiv({ cls: "vt-gw-practice" });
    practice.createDiv({ cls: "vt-gr-small", text: t("goal.write.practiceHead") });
    const row = practice.createDiv({ cls: "vt-gr-btn-row" });
    for (const id of latest.weak) {
      const title = this.deps.topicTitle(id) ?? id;
      learnButton(row, { label: t("goal.write.practice", { title }), icon: "play", ghost: true, onClick: () => this.deps.practice(id) });
    }
  }

  private async onSubmit(): Promise<void> {
    const r = await this.deps.submit(this.path);
    if (r === "graded") new Notice(t("goal.write.graded"));
    else if (r === "failed") new Notice(t("goal.write.failed"));
    else if (r === "no-goal") new Notice(t("goal.write.noGoal"));
    else if (r === "no-ai") new Notice(t("goal.write.noAi"));
    else if (r === "empty") new Notice(t("goal.write.empty"));
    if (this.alive) void this.render();
  }
}
