import { Component } from "obsidian";
import { t } from "../../core/i18n";
import type { VocabEntry } from "../../core/model/entry";
import type { NotePassage } from "../../core/model/learner";
import { markPassage, passageParagraphs, passageStage } from "../../core/reading/passage";
import type { AiStatus } from "../../services/ai/AiService";
import { learnErrorText } from "../blocks/learnUi";

// 生字集短文 tab (規劃書 19 step 5): the AI's continuation scene with the
// note's liked words in it. Tap a word to tick it (the ticked words are what
// the 單字 tab asks); colour = stage by cumulative correct answers.

export interface PassageTabOptions {
  path: string;
  // The note's liked words (in scope, not deleted).
  liked(): VocabEntry[];
  passage(): NotePassage | undefined;
  save(p: NotePassage): void;
  correct(ids: ReadonlySet<string>): Map<string, number>;
  aiStatus(): AiStatus;
  write(words: VocabEntry[]): Promise<string>;
  // The ticks changed: the 單字 tab's count / scope moves.
  onChecked(): void;
}

const NOW = () => new Date().toISOString();

function statusText(s: AiStatus): string {
  if (s === "disabled") return t("practice.grammar.aiOff");
  if (s === "no_key") return t("practice.grammar.noKey");
  if (s === "offline") return t("practice.grammar.offline");
  return "";
}

// Returns the redraw function (the panel calls it when answers / hearts change).
export function mountPassageTab(el: HTMLElement, owner: Component, o: PassageTabOptions): () => void {
  let alive = true;
  let working = false;
  let error = "";
  owner.register(() => {
    alive = false;
  });

  const current = (): NotePassage => o.passage() ?? { id: o.path, path: o.path, checked: [], at: NOW() };

  const toggle = (id: string) => {
    const p = current();
    const checked = p.checked.includes(id) ? p.checked.filter((x) => x !== id) : [...p.checked, id];
    o.save({ ...p, checked, at: NOW() });
    o.onChecked();
    draw();
  };

  const generate = async () => {
    const words = o.liked();
    if (!words.length || working) return;
    working = true;
    error = "";
    draw();
    try {
      const text = await o.write(words);
      const p = current();
      o.save({ ...p, text, words: words.map((w) => w.id), at: NOW() });
    } catch (e) {
      error = learnErrorText(e);
    } finally {
      working = false;
      if (alive) draw();
    }
  };

  const wordEl = (parent: HTMLElement, label: string, id: string, counts: Map<string, number>, checked: Set<string>) => {
    const n = counts.get(id) ?? 0;
    const cls = ["vt-sp-word", `vt-sp-stage-${passageStage(n)}`];
    if (checked.has(id)) cls.push("is-checked");
    const span = parent.createSpan({
      cls,
      text: label,
      attr: { role: "button", tabindex: "0", "aria-pressed": String(checked.has(id)), title: t("noteReview.passage.correct", { n }) },
    });
    span.addEventListener("click", () => toggle(id));
    span.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle(id);
      }
    });
  };

  function draw(): void {
    if (!alive) return;
    el.empty();
    const liked = o.liked();
    if (!liked.length) {
      el.createDiv({ cls: "vt-sp-empty", text: t("noteReview.passage.none") });
      return;
    }
    const p = o.passage();
    const ids = new Set(liked.map((e) => e.id));
    const counts = o.correct(ids);
    const checked = new Set((p?.checked ?? []).filter((id) => ids.has(id)));
    const status = o.aiStatus();
    const blocked = statusText(status);

    const bar = el.createDiv({ cls: "vt-sp-bar" });
    const gen = bar.createEl("button", {
      cls: "vt-learn-btn",
      text: working ? t("noteReview.passage.working") : t(p?.text ? "noteReview.passage.regenerate" : "noteReview.passage.generate"),
    });
    gen.disabled = working || status !== "ready";
    gen.addEventListener("click", () => void generate());
    if (checked.size) {
      const clear = bar.createEl("button", { cls: "vt-learn-btn", text: t("noteReview.passage.reselect") });
      clear.addEventListener("click", () => {
        o.save({ ...current(), checked: [], at: NOW() });
        o.onChecked();
        draw();
      });
    }
    if (blocked) bar.createSpan({ cls: "vt-sp-status", text: blocked });
    if (error) el.createDiv({ cls: "vt-sp-error", text: error });
    el.createDiv({ cls: "vt-sp-hint", text: t("noteReview.passage.hint") });

    const used = new Set<string>();
    if (p?.text) {
      const text = el.createDiv({ cls: "vt-sp-text" });
      const words = liked.map((e) => ({ id: e.id, word: e.word }));
      for (const para of passageParagraphs(p.text)) {
        const pe = text.createEl("p");
        for (const seg of markPassage(para, words)) {
          if ("id" in seg) {
            used.add(seg.id);
            wordEl(pe, seg.text, seg.id, counts, checked);
          } else pe.appendText(seg.text);
        }
      }
    }
    const rest = liked.filter((e) => !used.has(e.id));
    if (rest.length) {
      const box = el.createDiv({ cls: "vt-sp-unused" });
      box.createDiv({ cls: "vt-sp-unused-title", text: t(p?.text ? "noteReview.passage.unused" : "noteReview.passage.liked") });
      const chips = box.createDiv({ cls: "vt-sp-chips" });
      for (const e of rest) wordEl(chips, e.word, e.id, counts, checked);
    }
  }

  draw();
  return draw;
}
