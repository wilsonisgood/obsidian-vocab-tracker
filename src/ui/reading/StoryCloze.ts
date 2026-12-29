import type { App, MarkdownPostProcessorContext } from "obsidian";
import { t } from "../../core/i18n";
import type { VocabEntry } from "../../core/model/entry";
import type { PracticeQuestion } from "../../core/model/practice";
import { buildCloze, type ClozeWord } from "../../core/reading/storyCloze";
import { sha1 } from "../../core/text/hash";
import { segmentText, type Lookup } from "../../core/wordlists/scan";
import { vocabLookup } from "../../core/wordlists/vocabLookup";
import type { ScenarioService } from "../../services/practice/ScenarioService";
import { SKIP } from "./examHighlight";
import type { ReviewPrefs } from "./noteReviewModel";
import { UnitWords, wordsOf } from "./storyWords";

// 規劃書 19 §1: 挖空 in a story note's reading view. A post-processor blanks
// the note's hearted words (at most two per paragraph), a tap opens four
// options + 跳過; answers go through the note's scenario lane like any other
// practice answer (events, 錯題本, 答對次數).

export const CLOZE_CLS = "vt-cloze";
const MAX_PER_PARAGRAPH = 2;
const BLANK = "____";

export interface StoryClozeDeps {
  app: App;
  entries: () => readonly VocabEntry[];
  inflections: () => boolean;
  prefs: (path: string) => ReviewPrefs;
  frontmatterOf: (path: string) => Record<string, unknown> | null | undefined;
  learner: { ensureLoaded(): Promise<void>; upsertPracticeQuestions(qs: readonly PracticeQuestion[]): void };
  scenario: (path: string) => Pick<ScenarioService, "answer" | "skip" | "markGuessed">;
}

interface Occurrence {
  node: Text;
  start: number; // in the node
  at: number; // in the paragraph's text
  surface: string;
  lemma: string;
  entry: VocabEntry;
  nth: number; // among this lemma's occurrences in the paragraph
}

type ClozeScenario = Pick<ScenarioService, "answer" | "skip" | "markGuessed">;

type Answered = { state: "correct" | "wrong" | "skipped" | "guessed"; given?: string };

// How long 「我是猜的」 stays beside a right blank.
const GUESS_MS = 5000;

export class StoryCloze {
  // Same-session answers survive a re-render; not kept across restarts.
  private answered = new Map<string, Answered>();
  private units: UnitWords;
  private lookupKey = "";
  private lookup: Lookup | null = null;
  private byWord = new Map<string, VocabEntry>();
  private popup: { el: HTMLElement; off: () => void } | null = null;
  private guessTimers = new WeakMap<HTMLElement, number>();

  constructor(private deps: StoryClozeDeps) {
    this.units = new UnitWords(deps.app);
  }

  reset(path: string): void {
    for (const k of [...this.answered.keys()]) if (k.startsWith(`${path}\n`)) this.answered.delete(k);
    this.closePopup();
  }

  process = (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
    const path = ctx.sourcePath;
    if (!path || this.deps.prefs(path).cloze !== true) return;
    // Just after ♡ writes its ==mark== the metadata cache is empty for a moment.
    const fm = this.deps.frontmatterOf(path) ?? (ctx.frontmatter as Record<string, unknown> | undefined);
    if (fm?.["rf-source"] !== "story") return;
    this.buildLookup();
    if (!this.lookup) return;
    const chapter = wordsOf(fm);
    const paragraphs = el.tagName === "P" ? [el] : Array.from(el.querySelectorAll("p"));
    const info = ctx.getSectionInfo(el);
    let unit: ClozeWord[] | null = null;
    paragraphs.forEach((p, idx) => {
      if (p.closest(SKIP) || p.querySelector(`.${CLOZE_CLS}`)) return;
      const found = this.occurrences(p);
      if (!found) return;
      unit ??= this.units.of(path, fm);
      this.blank(p, found.occ, found.text, path, chapter, unit, (info?.lineStart ?? 0) * 100 + idx);
    });
  };

  private buildLookup(): void {
    const infl = this.deps.inflections();
    const liked = this.deps.entries().filter((e) => e.liked === true && !e.deletedAt);
    const key = `${infl}|${liked.map((e) => e.id + e.word).join(",")}`;
    if (key === this.lookupKey) return;
    this.lookupKey = key;
    this.byWord = new Map();
    for (const e of liked) {
      const w = e.word.trim().toLowerCase();
      if (/^[a-z][a-z'-]*$/.test(w) && !this.byWord.has(w)) this.byWord.set(w, e);
    }
    this.lookup = this.byWord.size ? vocabLookup(new Set(this.byWord.keys()), infl) : null;
  }

  // The hearted words in a paragraph, in reading order, with their place in
  // the paragraph's text (the badge and our own cells aren't text).
  private occurrences(p: HTMLElement): { occ: Occurrence[]; text: string } | null {
    const skipEl = `.vt-pbadge, .${CLOZE_CLS}`;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement?.closest(skipEl) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const occ: Occurrence[] = [];
    const seen = new Map<string, number>();
    let text = "";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const node = n as Text;
      const v = node.nodeValue ?? "";
      const skipped = !!node.parentElement?.closest(SKIP);
      const segs = skipped || !/[A-Za-z]/.test(v) ? null : segmentText(v, this.lookup!);
      if (segs) {
        let pos = 0;
        for (const s of segs) {
          if (typeof s === "string") {
            pos += s.length;
            continue;
          }
          const lemma = s.tags[0];
          const entry = this.byWord.get(lemma);
          if (entry) {
            const nth = seen.get(lemma) ?? 0;
            seen.set(lemma, nth + 1);
            occ.push({ node, start: pos, at: text.length + pos, surface: s.word, lemma, entry, nth });
          }
          pos += s.word.length;
        }
      }
      text += v;
    }
    return occ.length ? { occ, text } : null;
  }

  private blank(
    p: HTMLElement,
    occ: Occurrence[],
    text: string,
    path: string,
    chapter: ClozeWord[],
    unit: ClozeWord[],
    seq: number
  ): void {
    const cells: { o: Occurrence; q: PracticeQuestion; answerText: string; correctId: string }[] = [];
    for (const o of occ) {
      if (cells.length >= MAX_PER_PARAGRAPH) break;
      const seed = `${path}|${text}|${o.lemma}|${o.nth}`;
      const built = buildCloze({ surface: o.surface, lemma: o.lemma, pos: o.entry.partOfSpeech, chapterWords: chapter, unitWords: unit, seed });
      if (!built) continue;
      const ids = ["a", "b", "c", "d"];
      const now = new Date().toISOString();
      const q: PracticeQuestion = {
        id: `cloze:${sha1(seed).slice(0, 16)}`,
        track: "vocab",
        scenario: { id: `cloze:${path}`, scene: path.replace(/^.*\//, "").replace(/\.md$/i, ""), seq },
        kind: "pick-word",
        text: text.slice(0, o.at) + BLANK + text.slice(o.at + o.surface.length),
        options: built.options.map((x, i) => ({ id: ids[i], text: x })),
        answerId: ids[built.answerIndex],
        explanation: "",
        focus: { kind: "word", id: o.entry.id },
        createdAt: now,
        updatedAt: now,
      };
      cells.push({ o, q, answerText: o.surface, correctId: q.answerId });
    }
    // Back to front, so earlier offsets in a shared text node stay valid.
    const byNode = new Map<Text, typeof cells>();
    for (const c of cells) byNode.set(c.o.node, [...(byNode.get(c.o.node) ?? []), c]);
    for (const [node, list] of byNode) {
      list.sort((a, b) => b.o.start - a.o.start);
      const cur: Text = node;
      for (const c of list) {
        cur.splitText(c.o.start + c.o.surface.length);
        const mid = cur.splitText(c.o.start);
        const span = createSpan({ cls: CLOZE_CLS });
        mid.replaceWith(span);
        this.paint(span, c, path);
      }
    }
  }

  private paint(span: HTMLElement, c: { o: Occurrence; q: PracticeQuestion; answerText: string }, path: string): void {
    const key = `${path}\n${c.q.id}`;
    const done = this.answered.get(key);
    span.empty();
    span.removeClasses(["is-open", "is-correct", "is-wrong", "is-skipped", "is-guessed", "is-flash"]);
    if (done) {
      this.showAnswered(span, c.answerText, done);
    } else {
      this.paintBlank(span);
    }
    span.addEventListener("click", (e) => {
      const a = this.answered.get(key);
      if (a) {
        // A right blank tapped again brings 「我是猜的」 back.
        if (a.state === "correct" && !(e.target as HTMLElement).closest(".vt-cloze-guess")) {
          e.preventDefault();
          e.stopPropagation();
          this.showGuess(span, c, path);
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation(); // not the reading view's tap-a-word menu
      this.openPopup(span, c, path);
    });
    span.addEventListener("keydown", (e) => {
      if ((e.key !== "Enter" && e.key !== " ") || this.answered.has(key)) return;
      e.preventDefault();
      e.stopPropagation();
      this.openPopup(span, c, path);
    });
  }

  private paintBlank(span: HTMLElement): void {
    span.setText(BLANK);
    span.setAttr("role", "button");
    span.setAttr("tabindex", "0");
    span.setAttr("aria-label", t("noteReview.cloze.pick"));
  }

  private showAnswered(span: HTMLElement, answer: string, a: Answered): void {
    span.removeAttribute("role");
    span.removeAttribute("tabindex");
    span.removeAttribute("aria-label");
    span.addClass("is-answered", `is-${a.state}`);
    span.createSpan({ cls: "vt-cloze-word", text: answer });
    if (a.state === "guessed") span.createSpan({ cls: "vt-cloze-tag", text: t("noteReview.cloze.guessed") });
    if (a.state === "wrong" && a.given) span.createEl("s", { cls: "vt-cloze-given", text: a.given });
  }

  private async record(path: string, q: PracticeQuestion, fn: (s: ClozeScenario) => void): Promise<void> {
    try {
      await this.deps.learner.ensureLoaded();
      this.deps.learner.upsertPracticeQuestions([q]);
      fn(this.deps.scenario(path));
    } catch (err) {
      console.error("Vocab Tracker: couldn't record the cloze answer", err);
    }
  }

  // 「我是猜的」 (規劃書 19 §1.7): beside a right blank for a few seconds.
  // Pressed, the question goes to the 錯題區 like a wrong one and the blank
  // shows as guessed.
  private showGuess(span: HTMLElement, c: { q: PracticeQuestion; answerText: string }, path: string): void {
    this.hideGuess(span);
    const b = span.createEl("button", {
      cls: "vt-cloze-guess",
      text: t("noteReview.cloze.guess"),
      attr: { type: "button", "aria-label": t("noteReview.cloze.guessAria") },
    });
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation(); // not the options box, not the tap-a-word menu
      this.hideGuess(span);
      this.answered.set(`${path}\n${c.q.id}`, { state: "guessed" });
      span.empty();
      span.removeClasses(["is-correct", "is-flash"]);
      this.showAnswered(span, c.answerText, { state: "guessed" });
      void this.record(path, c.q, (s) => s.markGuessed(c.q));
    });
    this.guessTimers.set(span, window.setTimeout(() => this.hideGuess(span), GUESS_MS));
  }

  private hideGuess(span: HTMLElement): void {
    const timer = this.guessTimers.get(span);
    if (timer !== undefined) window.clearTimeout(timer);
    this.guessTimers.delete(span);
    span.querySelector(".vt-cloze-guess")?.remove();
  }

  private openPopup(span: HTMLElement, c: { o: Occurrence; q: PracticeQuestion; answerText: string }, path: string): void {
    this.closePopup();
    span.addClass("is-open");
    const el = document.body.createDiv({ cls: ["vt", "vt-cloze-pop"], attr: { role: "listbox", "aria-label": t("noteReview.cloze.pick") } });
    const finish = (state: Answered["state"], given?: string) => {
      this.closePopup();
      this.answered.set(`${path}\n${c.q.id}`, { state, given });
      span.empty();
      span.removeClasses(["is-open"]);
      this.showAnswered(span, c.answerText, { state, given });
      if (state === "correct") {
        span.addClass("is-flash");
        window.setTimeout(() => span.removeClass("is-flash"), 1200);
        this.showGuess(span, c, path);
      }
    };
    const run = (fn: (s: ClozeScenario) => void) => this.record(path, c.q, fn);
    for (const o of c.q.options) {
      const b = el.createEl("button", { cls: "vt-cloze-opt", text: o.text, attr: { role: "option" } });
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const ok = o.id === c.q.answerId;
        finish(ok ? "correct" : "wrong", ok ? undefined : o.text);
        void run((s) => s.answer(c.q, o.id, ok, { hinted: false, fromMistakes: false, qtype: "story-cloze" }));
      });
    }
    const skip = el.createEl("button", { cls: ["vt-cloze-opt", "vt-cloze-skip"], text: t("noteReview.cloze.skip") });
    skip.addEventListener("click", (e) => {
      e.stopPropagation();
      finish("skipped");
      void run((s) => s.skip(c.q));
    });

    // Below the blank, kept inside the screen (above it when there's no room).
    const r = span.getBoundingClientRect();
    const w = Math.min(el.offsetWidth || 240, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    el.setCssStyles({ left: `${left}px`, maxWidth: `${window.innerWidth - 16}px` });
    const h = el.offsetHeight;
    const below = r.bottom + 6;
    el.setCssStyles({ top: `${below + h > window.innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : below}px` });

    const onDown = (e: Event) => {
      if (!el.contains(e.target as Node) && e.target !== span) this.closePopup();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") this.closePopup();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    const scroller = span.closest(".markdown-preview-view, .cm-scroller");
    scroller?.addEventListener("scroll", () => this.closePopup(), { once: true });
    this.popup = {
      el,
      off: () => {
        document.removeEventListener("pointerdown", onDown, true);
        document.removeEventListener("keydown", onKey, true);
        span.removeClass("is-open");
      },
    };
    (el.firstElementChild as HTMLElement | null)?.focus();
  }

  closePopup(): void {
    if (!this.popup) return;
    this.popup.off();
    this.popup.el.remove();
    this.popup = null;
  }
}
