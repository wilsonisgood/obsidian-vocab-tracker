import type { GoalMark, GoalRecord, GoalSentence, GoalSkill, GoalStage, GoalWriting, GrammarLevel, StageFeedback, StagePractice } from "./model";

// learner.json `goals` read back defensively, and merged across devices:
// union by id, the newer updatedAt wins (a tombstone too). Pure.

const str = (v: unknown): v is string => typeof v === "string" && v !== "";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isIso = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const LEVELS: readonly GrammarLevel[] = ["base", "rich", "precise"];

function skill(raw: unknown): GoalSkill | null {
  if (!isObj(raw)) return null;
  if (raw.kind === "grammar" && str(raw.topicId)) {
    const s: GoalSkill = {
      kind: "grammar",
      topicId: raw.topicId,
      why: text(raw.why),
      level: LEVELS.includes(raw.level as GrammarLevel) ? (raw.level as GrammarLevel) : "precise",
    };
    if (str(raw.before)) s.before = raw.before;
    if (str(raw.after)) s.after = raw.after;
    if (raw.excluded === true) s.excluded = true;
    return s;
  }
  if (raw.kind === "vocab" && str(raw.text)) {
    const s: GoalSkill = { kind: "vocab", text: raw.text, zh: text(raw.zh), example: text(raw.example) };
    if (str(raw.entryId)) s.entryId = raw.entryId;
    if (raw.excluded === true) s.excluded = true;
    return s;
  }
  return null;
}

const FEEDBACKS: readonly StageFeedback[] = ["tooMuch", "right", "tooLittle"];
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter(str) : []);

function practice(raw: unknown): StagePractice | null {
  if (!isObj(raw)) return null;
  if (raw.kind === "vocab") return { kind: "vocab", words: strs(raw.words) };
  if (raw.kind === "poly") return { kind: "poly", senseIds: strs(raw.senseIds) };
  if (raw.kind === "grammar") return { kind: "grammar", topicIds: strs(raw.topicIds) };
  if (raw.kind === "work" && str(raw.prompt)) return { kind: "work", prompt: raw.prompt };
  return null;
}

function stage(raw: unknown): GoalStage | null {
  if (!isObj(raw) || !str(raw.id) || typeof raw.round !== "number" || !Number.isInteger(raw.round) || raw.round < 1) return null;
  const practices: StagePractice[] = [];
  for (const p of Array.isArray(raw.practices) ? raw.practices : []) {
    const one = practice(p);
    if (one) practices.push(one);
  }
  const days = typeof raw.days === "number" && Number.isFinite(raw.days) && raw.days >= 1 ? Math.round(raw.days) : 7;
  const s: GoalStage = { id: raw.id, round: raw.round, title: text(raw.title), canDo: text(raw.canDo), days, practices };
  if (isIso(raw.startedAt)) s.startedAt = raw.startedAt;
  if (isIso(raw.doneAt)) s.doneAt = raw.doneAt;
  if (FEEDBACKS.includes(raw.feedback as StageFeedback)) s.feedback = raw.feedback as StageFeedback;
  if (typeof raw.extraDays === "number" && Number.isFinite(raw.extraDays) && raw.extraDays > 0) s.extraDays = Math.round(raw.extraDays);
  if (str(raw.recap)) s.recap = raw.recap.slice(0, 200);
  return s;
}

export function normalizeGoal(raw: unknown): GoalRecord | null {
  if (!isObj(raw) || !str(raw.id) || !isIso(raw.createdAt) || !isIso(raw.updatedAt)) return null;
  if (raw.source !== "preset" && raw.source !== "ai") return null;
  // Skills keep their positions (marks point at them): a bad one becomes an
  // excluded placeholder rather than shifting the rest.
  const skills: GoalSkill[] = (Array.isArray(raw.skills) ? raw.skills : []).map(
    (s) => skill(s) ?? { kind: "vocab", text: "?", zh: "", example: "", excluded: true }
  );
  const sample: GoalSentence[] = [];
  for (const s of Array.isArray(raw.sample) ? raw.sample : []) {
    if (!isObj(s) || !str(s.en)) continue;
    const marks: GoalMark[] = [];
    for (const m of Array.isArray(s.marks) ? s.marks : []) {
      if (isObj(m) && str(m.text) && typeof m.skill === "number" && Number.isInteger(m.skill) && m.skill >= 0 && m.skill < skills.length) {
        marks.push({ text: m.text, skill: m.skill });
      }
    }
    sample.push({ en: s.en, marks });
  }
  const title = isObj(raw.title) ? { en: text(raw.title.en), zh: text(raw.title.zh) } : { en: "", zh: "" };
  const g: GoalRecord = {
    id: raw.id,
    source: raw.source,
    text: text(raw.text),
    title,
    sample,
    skills,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
  if (str(raw.buddy)) g.buddy = raw.buddy;
  if (Array.isArray(raw.basis)) g.basis = raw.basis.filter(str);
  if (isIso(raw.doneAt)) g.doneAt = raw.doneAt;
  if (isIso(raw.deletedAt)) g.deletedAt = raw.deletedAt;
  if (Array.isArray(raw.writings)) {
    const w: GoalWriting[] = [];
    for (const x of raw.writings) {
      if (!isObj(x) || !str(x.notePath) || !isIso(x.at)) continue;
      const one: GoalWriting = { notePath: x.notePath, at: x.at };
      if (typeof x.score === "number") one.score = x.score;
      w.push(one);
    }
    g.writings = w;
  }
  if (Array.isArray(raw.stages)) {
    const seen = new Set<string>();
    const list: GoalStage[] = [];
    for (const x of raw.stages) {
      const one = stage(x);
      if (!one || seen.has(one.id)) continue;
      seen.add(one.id);
      list.push(one);
    }
    if (list.length) g.stages = list;
  }
  if (str(raw.stagesNote)) g.stagesNote = raw.stagesNote.slice(0, 200);
  if (isIso(raw.pausedAt)) g.pausedAt = raw.pausedAt;
  if (typeof raw.share === "number" && Number.isFinite(raw.share) && raw.share >= 1 && raw.share <= 100) g.share = raw.share;
  return g;
}

const ms = (iso: string) => Date.parse(iso) || 0;

export function mergeGoals(a: readonly GoalRecord[], b: readonly GoalRecord[]): GoalRecord[] {
  const map = new Map<string, GoalRecord>();
  for (const g of [...a, ...b]) {
    const cur = map.get(g.id);
    if (!cur || ms(g.updatedAt) > ms(cur.updatedAt)) map.set(g.id, g);
  }
  return [...map.values()].sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : x.id < y.id ? -1 : 1));
}
