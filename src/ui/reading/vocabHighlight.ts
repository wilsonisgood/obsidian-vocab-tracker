import { MarkdownRenderChild, type MarkdownPostProcessorContext } from "obsidian";
import type { VocabEntry } from "../../core/model/entry";
import { segmentText, type Lookup } from "../../core/wordlists/scan";
import { savedWords, vocabLookup } from "../../core/wordlists/vocabLookup";
import { EXAM_WORD_CLS, SKIP } from "./examHighlight";

export const VOCAB_AUTO_CLS = "vt-vocab-auto";

// Highlights saved words in every note's reading view, like the ==word==
// that adding a word writes into the note it came from. View-only: other
// notes' markdown is never touched, so deleting the word (or turning the
// setting off) leaves no trace. Each hit is a real <mark>, so the exam
// underliner skips it and processMarks() makes it open the word card.
export function highlightVocabWords(el: HTMLElement, lookup: Lookup): void {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest(SKIP) || !/[A-Za-z]/.test(n.nodeValue ?? "")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  // Collect first: replacing nodes mid-walk would derail the walker.
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);

  for (const node of nodes) {
    const segments = segmentText(node.nodeValue ?? "", lookup);
    if (!segments) continue;
    const frag = document.createDocumentFragment();
    for (const seg of segments) {
      if (typeof seg === "string") {
        frag.appendChild(document.createTextNode(seg));
        continue;
      }
      const mark = frag.createEl("mark", { cls: VOCAB_AUTO_CLS, text: seg.word });
      // The saved word ("analyze" for text that says "analyzed").
      mark.dataset.vtWord = seg.tags[0];
    }
    node.replaceWith(frag);
  }
}

// Whether any text in this section matches, highlighted already or not.
function mentions(el: HTMLElement, lookup: Lookup): boolean {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (segmentText(n.nodeValue ?? "", lookup)) return true;
  return false;
}

// Back to plain text, so a section can be highlighted again. Exam underlines
// too: a word is one or the other, and saving it switches which.
function clearHighlights(el: HTMLElement): void {
  const parents = new Set<Node>();
  el.querySelectorAll(`mark.${VOCAB_AUTO_CLS}, .${EXAM_WORD_CLS}`).forEach((hit) => {
    if (hit.parentNode) parents.add(hit.parentNode);
    hit.replaceWith(...Array.from(hit.childNodes));
  });
  parents.forEach((p) => p.normalize());
}

export interface VocabHighlighterDeps {
  entries: () => readonly VocabEntry[];
  enabled: () => boolean;
  inflections: () => boolean;
  // A setting changed: re-run the reading views' post-processors.
  rerender: () => void;
  // A section was highlighted again in place: make its marks clickable and
  // underline its exam words (what the later post-processors do).
  redecorate: (el: HTMLElement) => void;
  // The saved words changed and the rendered sections are up to date.
  wordsChanged?: () => void;
}

export function changedWords(before: ReadonlySet<string>, after: ReadonlySet<string>): Set<string> {
  return new Set([...[...before].filter((w) => !after.has(w)), ...[...after].filter((w) => !before.has(w))]);
}

// Keeps the lookup current. Most data:changed events (a review, a liked
// word, a settings edit elsewhere) leave the saved words alone and do
// nothing here. A word added or deleted (♡ while reading) updates only the
// sections that mention it, in place: re-rendering the note for it threw the
// reader hundreds of pixels off and blanked the page for a moment.
export class VocabHighlighter {
  private settings: string | null = null;
  private words: ReadonlySet<string> = new Set();
  private lookup: Lookup | null = null;
  // Sections on screen or kept by a reading view.
  private live = new Set<HTMLElement>();

  constructor(private deps: VocabHighlighterDeps) {}

  // Call on the store's data:changed.
  refresh(): void {
    const settings = this.settings;
    const words = this.words;
    this.build();
    if (settings === null) return;
    if (settings !== this.settings) return this.deps.rerender();
    const changed = changedWords(words, this.words);
    if (!changed.size) return;
    this.update(vocabLookup(changed, this.deps.inflections()));
    this.deps.wordsChanged?.();
  }

  process = (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
    if (this.settings === null) this.build();
    const child = new MarkdownRenderChild(el);
    child.register(() => this.live.delete(el));
    this.live.add(el);
    ctx.addChild(child);
    if (this.lookup) highlightVocabWords(el, this.lookup);
  };

  private update(changed: Lookup): void {
    for (const el of this.live) {
      if (!mentions(el, changed)) continue;
      clearHighlights(el);
      if (this.lookup) highlightVocabWords(el, this.lookup);
      this.deps.redecorate(el);
    }
  }

  private build(): void {
    const enabled = this.deps.enabled();
    const inflections = this.deps.inflections();
    this.words = enabled ? savedWords(this.deps.entries()) : new Set<string>();
    this.settings = `${enabled}|${inflections}`;
    this.lookup = this.words.size > 0 ? vocabLookup(this.words, inflections) : null;
  }
}
