import type { Component } from "obsidian";
import { t } from "../../core/i18n";
import type { VocabEntry } from "../../core/model/entry";
import type { LearnEvent } from "../../core/model/learner";
import type { PracticeQuestion } from "../../core/model/practice";
import type { QuestionRef } from "../../core/model/thread";
import { buildCloze, type ClozeWord } from "../../core/reading/storyCloze";
import {
  buildScrambleQuestion,
  extractScrambleSentences,
  isScrambleRight,
  orderScramble,
  placedText,
  scrambleGiven,
  scrambleIds,
  scrambleStageOf,
  shuffleChunks,
  stage1Correct,
  type ScrambleChunk,
  type ScrambleSentence,
} from "../../core/reading/storyScramble";
import { vocabLookup } from "../../core/wordlists/vocabLookup";
import type { ScenarioService } from "../../services/practice/ScenarioService";
import { learnButton } from "../blocks/learnUi";
import { clearQuestion, reportQuestion } from "../buddy/questionRegistry";
import { wordsOf } from "./storyWords";

// 規劃書 19 §1.6: the 拼句 tab of 「複習這篇筆記」 (story notes only). Taps
// build the sentence from phrase chunks; after two right answers the same
// sentence comes back as chunks + one blank to fill from 4 words.

export interface ScrambleDeps {
  path: string;
  scene: string;
  // The note's hearted words.
  liked: () => VocabEntry[];
  inflections: () => boolean;
  read: () => Promise<string | null>;
  frontmatter: () => Record<string, unknown> | null | undefined;
  unitWords: (fm: Record<string, unknown> | null | undefined) => ClozeWord[];
  api: Pick<ScenarioService, "answer" | "markGuessed">;
  learner: {
    ensureLoaded(): Promise<void>;
    learnEvents(opts?: { track?: "vocab" }): readonly LearnEvent[];
    upsertPracticeQuestions(qs: PracticeQuestion[]): void;
  };
}

interface Current {
  s: ScrambleSentence;
  stage: 1 | 2;
  q: PracticeQuestion;
  pool: ScrambleChunk[]; // shuffled
  placed: string[]; // chunk ids
  choices?: { options: string[]; answer: string };
  picked?: string;
  result?: { correct: boolean; guessed: boolean };
}

export function mountScrambleTab(el: HTMLElement, owner: Component, deps: ScrambleDeps): () => void {
  el.addClass("vt-learn", "vt-ss");
  let sentences: ScrambleSentence[] = [];
  let byWord = new Map<string, VocabEntry>();
  let loaded = false;
  let cur: Current | null = null;
  const seen = new Set<string>();
  owner.register(() => clearQuestion(el));

  const correctOf = (s: ScrambleSentence) => stage1Correct(deps.learner.learnEvents({ track: "vocab" }), scrambleIds(deps.path, s.text).s1);

  async function load(): Promise<void> {
    await deps.learner.ensureLoaded();
    let md: string | null;
    try {
      md = await deps.read();
    } catch {
      md = null;
    }
    byWord = new Map();
    for (const e of deps.liked()) {
      const w = e.word.trim().toLowerCase();
      if (/^[a-z][a-z'-]*$/.test(w) && !byWord.has(w)) byWord.set(w, e);
    }
    sentences = byWord.size && md ? extractScrambleSentences(md, vocabLookup(new Set(byWord.keys()), deps.inflections())) : [];
    loaded = true;
    if (!cur || !sentences.some((s) => s.text === cur!.s.text)) cur = null;
    if (!cur) next();
    else render();
  }

  function next(): void {
    cur = null;
    const fm = deps.frontmatter();
    for (const s of orderScramble(sentences, correctOf, (x) => seen.has(x.text))) {
      const entry = byWord.get(s.lemma);
      if (!entry) {
        seen.add(s.text);
        continue;
      }
      const n = correctOf(s);
      let stage: 1 | 2 = scrambleStageOf(n);
      let choices: Current["choices"];
      if (stage === 2) {
        const built = buildCloze({
          surface: s.surface,
          lemma: s.lemma,
          pos: entry.partOfSpeech,
          chapterWords: wordsOf(fm),
          unitWords: deps.unitWords(fm),
          seed: `${deps.path}|${s.text}`,
        });
        if (built) choices = { options: built.options, answer: built.options[built.answerIndex] };
        else stage = 1;
      }
      const q = buildScrambleQuestion({ path: deps.path, scene: deps.scene, stage, sentence: s, focusId: entry.id, now: new Date().toISOString() });
      deps.learner.upsertPracticeQuestions([q]);
      cur = { s, stage, q, pool: shuffleChunks(q.options, `${q.id}|${n}`), placed: [], choices };
      break;
    }
    render();
  }

  function report(): void {
    if (!cur) {
      clearQuestion(el);
      return;
    }
    const done = !!cur.result;
    const ref: QuestionRef = {
      source: "player",
      kind: "scramble",
      text: done ? cur.s.text : cur.stage === 2 ? t("noteReview.scramble.reportBlank") : t("noteReview.scramble.reportText"),
      options: cur.pool.map((c) => c.text),
      answered: done,
      focus: cur.q.focus,
      track: "vocab",
    };
    if (done) {
      ref.answer = cur.s.text;
      ref.given = placedText(cur.q.options, cur.placed).join(" ") + (cur.picked ? ` [${cur.picked}]` : "");
      ref.correct = cur.result!.correct;
    }
    reportQuestion(el, ref);
  }

  function submit(c: Current): void {
    const orderOk = isScrambleRight(c.q.options, c.placed);
    const correct = orderOk && (!c.choices || c.picked === c.choices.answer);
    const given = scrambleGiven(placedText(c.q.options, c.placed), c.choices ? c.picked : undefined);
    deps.api.answer(c.q, given, correct, { hinted: false, fromMistakes: false, qtype: "story-scramble" });
    seen.add(c.s.text);
    c.result = { correct, guessed: false };
    render();
  }

  function render(): void {
    el.empty();
    report();
    if (!loaded) {
      el.createDiv({ cls: "vt-ss-note", text: t("noteReview.scramble.loading") });
      return;
    }
    if (sentences.length === 0) {
      el.createDiv({ cls: "vt-ss-note", text: t("noteReview.scramble.none") });
      return;
    }
    if (!cur) {
      const box = el.createDiv({ cls: "vt-ss-done" });
      box.createDiv({ text: t("noteReview.scramble.done") });
      learnButton(box, {
        label: t("noteReview.scramble.again"),
        cta: true,
        onClick: () => {
          seen.clear();
          next();
        },
      });
      return;
    }
    const c = cur;
    const head = el.createDiv({ cls: "vt-ss-head" });
    head.createSpan({ text: t("noteReview.scramble.progress", { n: Math.min(seen.size + (c.result ? 0 : 1), sentences.length), total: sentences.length }) });
    head.createSpan({ cls: "vt-ss-stage", text: t(c.stage === 2 ? "noteReview.scramble.stage2" : "noteReview.scramble.stage1") });

    const answered = !!c.result;
    const used = new Set(c.placed);
    const textOf = (id: string) => c.q.options.find((o) => o.id === id)?.text ?? "";

    el.createDiv({ cls: "vt-ss-label", text: t("noteReview.scramble.tray") });
    const tray = el.createDiv({ cls: "vt-ss-tray" });
    tray.toggleClass("is-empty", c.placed.length === 0);
    for (const id of c.placed) {
      const b = tray.createEl("button", { cls: "vt-ss-chunk is-placed", text: textOf(id) });
      b.disabled = answered;
      b.addEventListener("click", () => {
        c.placed = c.placed.filter((x) => x !== id);
        render();
      });
    }

    if (!answered) {
      el.createDiv({ cls: "vt-ss-label", text: t("noteReview.scramble.pool") });
      const pool = el.createDiv({ cls: "vt-ss-pool" });
      for (const ch of c.pool) {
        if (used.has(ch.id)) continue;
        const b = pool.createEl("button", { cls: "vt-ss-chunk", text: ch.text });
        b.addEventListener("click", () => {
          c.placed = [...c.placed, ch.id];
          render();
        });
      }
    }

    if (c.choices) {
      el.createDiv({ cls: "vt-ss-label", text: t("noteReview.scramble.pickWord") });
      const row = el.createDiv({ cls: "vt-ss-choices" });
      for (const w of c.choices.options) {
        const b = row.createEl("button", { cls: "vt-ss-choice", text: w });
        b.toggleClass("is-picked", c.picked === w);
        if (answered) {
          b.disabled = true;
          if (w === c.choices.answer) b.addClass("is-right");
          else if (c.picked === w) b.addClass("is-wrong");
        }
        b.addEventListener("click", () => {
          c.picked = w;
          render();
        });
      }
    }

    if (!answered) {
      const actions = el.createDiv({ cls: "vt-ss-actions" });
      const ready = c.placed.length === c.q.options.length && (!c.choices || c.picked !== undefined);
      const check = learnButton(actions, { label: t("noteReview.scramble.check"), cta: true, onClick: () => submit(c) });
      check.disabled = !ready;
      learnButton(actions, {
        label: t("noteReview.scramble.reset"),
        ghost: true,
        onClick: () => {
          c.placed = [];
          c.picked = undefined;
          render();
        },
      });
      learnButton(actions, {
        label: t("noteReview.scramble.skip"),
        ghost: true,
        onClick: () => {
          seen.add(c.s.text);
          next();
        },
      });
      return;
    }

    const res = c.result!;
    const fb = el.createDiv({ cls: `vt-ss-feedback ${res.correct ? "is-right" : "is-wrong"}` });
    fb.createDiv({ cls: "vt-ss-verdict", text: t(res.correct ? "noteReview.scramble.right" : "noteReview.scramble.wrong") });
    fb.createDiv({ cls: "vt-ss-answer", text: `${t("noteReview.scramble.answer")}: ${c.s.text}` });
    const actions = el.createDiv({ cls: "vt-ss-actions" });
    if (res.correct) {
      const g = learnButton(actions, {
        label: t(res.guessed ? "noteReview.scramble.guessedDone" : "noteReview.scramble.guessed"),
        ghost: true,
        onClick: () => {
          deps.api.markGuessed(c.q);
          res.guessed = true;
          render();
        },
      });
      g.disabled = res.guessed;
    }
    learnButton(actions, { label: t("noteReview.scramble.next"), cta: true, onClick: next });
  }

  render();
  void load();
  return () => void load();
}
