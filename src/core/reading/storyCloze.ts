// 規劃書 19 §1: 故事筆記的挖空. Pure parts: part of speech, word form
// (原形 / -s / -ed / -ing / -er / -est), distractors from the same chapter or
// unit, and which cells of a paragraph get blanked. No AI, no DOM.

export type ClozePos = "n." | "v." | "adj." | "adv." | "phr.";
export type ClozeForm = "base" | "s" | "ed" | "ing" | "er" | "est";

export interface ClozeWord {
  w: string;
  pos: string;
}

const POS_NAMES: Record<string, ClozePos> = {
  n: "n.", noun: "n.", nouns: "n.",
  v: "v.", vt: "v.", vi: "v.", verb: "v.", verbs: "v.",
  adj: "adj.", adjective: "adj.",
  adv: "adv.", adverb: "adv.",
  phr: "phr.", phrase: "phr.", phrasal: "phr.", idiom: "phr.",
};

// "noun", "n.", "verb; noun" → n. / n. / v.; null when it can't be told.
export function normalizePos(raw: string): ClozePos | null {
  const first = (raw ?? "").split(/[;,、/|]/)[0] ?? "";
  const head = first.trim().toLowerCase().replace(/\.+$/, "").split(/\s+/)[0] ?? "";
  return POS_NAMES[head] ?? null;
}

// ── Inflection ──────────────────────────────────────────────────

const PAST: Record<string, string> = {
  be: "was", go: "went", have: "had", do: "did", make: "made", take: "took", come: "came", see: "saw", get: "got",
  give: "gave", find: "found", think: "thought", tell: "told", become: "became", leave: "left", feel: "felt",
  put: "put", bring: "brought", begin: "began", keep: "kept", hold: "held", write: "wrote", stand: "stood",
  hear: "heard", let: "let", mean: "meant", set: "set", meet: "met", run: "ran", pay: "paid", sit: "sat",
  speak: "spoke", lie: "lay", lead: "led", read: "read", grow: "grew", lose: "lost", fall: "fell", send: "sent",
  build: "built", understand: "understood", draw: "drew", break: "broke", spend: "spent", cut: "cut", rise: "rose",
  drive: "drove", buy: "bought", wear: "wore", choose: "chose", eat: "ate", say: "said", know: "knew", fly: "flew",
  sell: "sold", teach: "taught", catch: "caught", win: "won", forget: "forgot", hide: "hid", sleep: "slept",
  throw: "threw", fight: "fought", sing: "sang", swim: "swam", drink: "drank", shake: "shook", steal: "stole",
  wake: "woke", bear: "bore", beat: "beat", bite: "bit", blow: "blew", feed: "fed", hang: "hung", hit: "hit",
  hurt: "hurt", lend: "lent", ride: "rode", ring: "rang", seek: "sought", shut: "shut", sink: "sank", sweep: "swept",
  tear: "tore", forgive: "forgave", overcome: "overcame",
};
// Past participles that differ from the past ("gone", "taken"): they read as -ed.
const PARTICIPLE: Record<string, string> = {
  be: "been", go: "gone", do: "done", take: "taken", see: "seen", give: "given", write: "written", speak: "spoken",
  grow: "grown", fall: "fallen", break: "broken", drive: "driven", wear: "worn", choose: "chosen", eat: "eaten",
  know: "known", fly: "flown", forget: "forgotten", hide: "hidden", throw: "thrown", sing: "sung", swim: "swum",
  drink: "drunk", shake: "shaken", steal: "stolen", wake: "woken", bear: "borne", beat: "beaten", bite: "bitten",
  blow: "blown", draw: "drawn", ride: "ridden", ring: "rung", rise: "risen", sink: "sunk", tear: "torn",
  begin: "begun", run: "run", come: "come", become: "become", forgive: "forgiven", overcome: "overcome",
};
const IRREG_S: Record<string, string> = {
  be: "is", have: "has", child: "children", man: "men", woman: "women", person: "people", foot: "feet",
  tooth: "teeth", mouse: "mice", goose: "geese", life: "lives", knife: "knives", wife: "wives", leaf: "leaves",
  wolf: "wolves", half: "halves", shelf: "shelves", thief: "thieves", self: "selves",
};
const O_ES = new Set(["go", "do", "hero", "potato", "tomato", "echo", "veto", "torpedo"]);
const IRREG_ER: Record<string, [string, string]> = {
  good: ["better", "best"], well: ["better", "best"], bad: ["worse", "worst"], far: ["farther", "farthest"],
  little: ["less", "least"], many: ["more", "most"], much: ["more", "most"],
};
// Multi-syllable verbs whose last consonant doubles (stress on the last syllable).
const DOUBLE_LAST = new Set([
  "admit", "commit", "permit", "submit", "omit", "refer", "prefer", "occur", "regret", "control", "begin", "forget",
  "equip", "expel", "compel", "repel", "upset", "rebel", "propel", "patrol", "transfer", "defer", "confer",
]);

const isVowel = (c: string | undefined) => !!c && /[aeiou]/.test(c);

function syllables(w: string): number {
  const m = w.toLowerCase().replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, m ? m.length : 1);
}

// stop → stopp-, plan → plann-, but not fix / play / open / visit.
function doubles(w: string): boolean {
  if (w.length < 3) return false;
  const [a, b, c] = [w[w.length - 3], w[w.length - 2], w[w.length - 1]];
  if (isVowel(c) || !isVowel(b) || isVowel(a) || /[wxy]/.test(c)) return false;
  return syllables(w) === 1 || DOUBLE_LAST.has(w);
}

// The form of `lemma` that `form` asks for; null when there's no sane one
// (a long adjective's -er, -ing of a phrase).
export function inflect(lemma: string, form: ClozeForm): string | null {
  const w = lemma.toLowerCase();
  if (!/^[a-z][a-z'-]*$/.test(w)) return null;
  switch (form) {
    case "base":
      return w;
    case "s": {
      if (IRREG_S[w]) return IRREG_S[w];
      if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + "ies";
      if (/(s|x|z|ch|sh)$/.test(w) || (w.endsWith("o") && O_ES.has(w))) return w + "es";
      return w + "s";
    }
    case "ed": {
      if (PAST[w]) return PAST[w];
      if (w.endsWith("e")) return w + "d";
      if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + "ied";
      return doubles(w) ? w + w[w.length - 1] + "ed" : w + "ed";
    }
    case "ing": {
      if (w === "be") return "being";
      if (w.endsWith("ie")) return w.slice(0, -2) + "ying";
      if (w.endsWith("e") && !/(ee|ye|oe)$/.test(w)) return w.slice(0, -1) + "ing";
      return doubles(w) ? w + w[w.length - 1] + "ing" : w + "ing";
    }
    case "er":
    case "est": {
      const k = form === "er" ? 0 : 1;
      if (IRREG_ER[w]) return IRREG_ER[w][k];
      const n = syllables(w);
      if (n >= 3 || (n === 2 && !/(y|le|ow|er)$/.test(w))) return null;
      if (/(ful|ous|ive|ing|ed|al|ic|ish)$/.test(w)) return null;
      const suf = form;
      if (w.endsWith("e")) return w + suf.slice(1);
      if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + "i" + suf;
      return doubles(w) ? w + w[w.length - 1] + suf : w + suf;
    }
  }
}

const FORMS: ClozeForm[] = ["base", "s", "ed", "ing", "er", "est"];

// Which form of `lemma` the text's `surface` is; null when it can't be told.
export function formOf(surface: string, lemma: string): ClozeForm | null {
  const s = surface.toLowerCase();
  const l = lemma.toLowerCase();
  if (s === l) return "base";
  for (const f of FORMS) if (inflect(l, f) === s) return f;
  if (PARTICIPLE[l] === s) return "ed";
  return null;
}

// The form a part of speech can take at all (a noun has no -ed).
export function formFitsPos(form: ClozeForm, pos: ClozePos): boolean {
  if (form === "base") return true;
  if (pos === "n.") return form === "s";
  if (pos === "v.") return form === "s" || form === "ed" || form === "ing";
  if (pos === "adj." || pos === "adv.") return form === "er" || form === "est";
  return false;
}

// Case of the text: "Went" / "WENT" / "went".
export function matchCase(surface: string, word: string): string {
  if (surface.length > 1 && surface === surface.toUpperCase() && /[A-Z]/.test(surface)) return word.toUpperCase();
  if (/^[A-Z]/.test(surface)) return word.charAt(0).toUpperCase() + word.slice(1);
  return word;
}

// ── Deterministic choice ────────────────────────────────────────

export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(xs: readonly T[], seed: string): T[] {
  const out = xs.slice();
  const r = rng(seedOf(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface ClozeAnswer {
  lemma: string;
  pos: ClozePos;
  form: ClozeForm;
}

// 3 distractor lemmas of the answer's part of speech, the chapter's first and
// the unit's after; each one has to be able to take the answer's form. null
// when there aren't 3 (the cell isn't blanked).
export function pickDistractors(
  answer: ClozeAnswer,
  chapterWords: readonly ClozeWord[],
  unitWords: readonly ClozeWord[],
  seed: string
): string[] | null {
  const taken = new Set<string>([answer.lemma.toLowerCase()]);
  const answerForm = inflect(answer.lemma, answer.form);
  const forms = new Set<string>(answerForm ? [answerForm] : []);
  const out: string[] = [];
  for (const [i, group] of [chapterWords, unitWords].entries()) {
    const pool: string[] = [];
    for (const c of group) {
      const lemma = c.w.trim().toLowerCase();
      if (!/^[a-z][a-z'-]*$/.test(lemma) || taken.has(lemma) || normalizePos(c.pos) !== answer.pos) continue;
      const f = inflect(lemma, answer.form);
      if (!f || forms.has(f)) continue;
      taken.add(lemma);
      forms.add(f);
      pool.push(lemma);
    }
    for (const lemma of shuffled(pool, `${seed}|${i}`)) {
      out.push(lemma);
      if (out.length === 3) return out;
    }
  }
  return null;
}

export interface BuiltCloze {
  form: ClozeForm;
  pos: ClozePos;
  // Four option texts in display order, cased like the text.
  options: string[];
  answerIndex: number;
}

// One blank: the answer's form and part of speech, its three distractors in
// the same form, in an order fixed by `seed`. null = leave the word alone.
export function buildCloze(o: {
  surface: string;
  lemma: string;
  // Part of speech: the chapter's own entry when it has one, else the entry's.
  pos: string | undefined;
  chapterWords: readonly ClozeWord[];
  unitWords: readonly ClozeWord[];
  seed: string;
}): BuiltCloze | null {
  const own = o.chapterWords.find((c) => c.w.trim().toLowerCase() === o.lemma.toLowerCase());
  const pos = normalizePos(own?.pos ?? "") ?? normalizePos(o.pos ?? "");
  if (!pos) return null;
  const form = formOf(o.surface, o.lemma);
  if (!form || !formFitsPos(form, pos)) return null;
  const ds = pickDistractors({ lemma: o.lemma, pos, form }, o.chapterWords, o.unitWords, o.seed);
  if (!ds) return null;
  const words = [o.surface.toLowerCase(), ...ds.map((d) => inflect(d, form)!)];
  const order = shuffled([0, 1, 2, 3], `${o.seed}|order`);
  return {
    form,
    pos,
    options: order.map((i) => matchCase(o.surface, words[i])),
    answerIndex: order.indexOf(0),
  };
}

// A paragraph's occurrences in reading order → the (at most `max`) that get
// blanked: the first ones `build` accepts.
export function planParagraph<C, B>(occurrences: readonly C[], build: (c: C, i: number) => B | null, max = 2): { at: number; cell: B }[] {
  const out: { at: number; cell: B }[] = [];
  for (let i = 0; i < occurrences.length && out.length < max; i++) {
    const cell = build(occurrences[i], i);
    if (cell) out.push({ at: i, cell });
  }
  return out;
}
