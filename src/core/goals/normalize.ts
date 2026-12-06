import type { GoalMark, GoalRecord, GoalSentence, GoalSkill, GoalWriting, GrammarLevel } from "./model";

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
