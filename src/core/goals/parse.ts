import type { GoalSentence, GoalSkill, GrammarLevel, GrammarSkill, VocabSkill } from "./model";
import type { SkillStatus } from "./model";

// goal.plan's answer → a goal draft (規劃書 17 §2.3), checked against the
// catalog and the learning record. Pure: the catalog lookups come in.

export interface GoalPlanRaw {
  reject?: unknown;
  title_en?: unknown;
  title_zh?: unknown;
  topics?: unknown;
  sample?: unknown;
  phrases?: unknown;
  buddy?: unknown;
  basis?: unknown;
}

export interface GoalDraft {
  title: { en: string; zh: string };
  sample: GoalSentence[];
  skills: GoalSkill[];
  buddy: string;
  basis: string[];
}

export type GoalPlanResult = { ok: GoalDraft } | { reject: string };

export interface ParseGoalDeps {
  // A catalog topic's difficulty, or undefined for an unknown id.
  difficulty(topicId: string): number | undefined;
  // Catalog order (for ties).
  order(topicId: string): number;
  status(topicId: string): SkillStatus;
}

export class GoalPlanError extends Error {}

export const MIN_STRENGTHEN = 1;
export const MIN_TOPICS = 2;
export const MAX_PHRASES = 8;
export const MAX_BASIS = 4;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const LEVELS: readonly GrammarLevel[] = ["base", "rich", "precise"];

// Throws GoalPlanError when what's left isn't a usable plan (the service
// retries once).
export function parseGoalPlan(raw: unknown, deps: ParseGoalDeps): GoalPlanResult {
  const o = obj(raw) as GoalPlanRaw;
  const reject = str(o.reject);
  if (reject) return { reject };

  // Topics: catalog ids only, once each, levels checked against the record.
  const seen = new Set<string>();
  const grammar: GrammarSkill[] = [];
  for (const t of arr(o.topics)) {
    const r = obj(t);
    const topicId = str(r.id);
    if (!topicId || seen.has(topicId) || deps.difficulty(topicId) === undefined) continue;
    seen.add(topicId);
    let level: GrammarLevel = LEVELS.includes(r.kind as GrammarLevel) ? (r.kind as GrammarLevel) : "precise";
    const mastered = deps.status(topicId) === "mastered";
    let before = str(r.before);
    let after = str(r.after);
    if (level === "base" && !mastered) {
      level = "precise";
      before = "";
      after = "";
    } else if (level !== "base" && mastered) level = "base";
    const skill: GrammarSkill = { kind: "grammar", topicId, why: str(r.why), level };
    if (level !== "base" && before && after) {
      skill.before = before;
      skill.after = after;
    }
    grammar.push(skill);
  }
  const strengthen = grammar.filter((g) => g.level !== "base").length;
  if (strengthen < MIN_STRENGTHEN || grammar.length < MIN_TOPICS) {
    throw new GoalPlanError(`goal.plan: ${grammar.length} topics, ${strengthen} to strengthen`);
  }
  // base first, then by difficulty, then catalog order.
  grammar.sort(
    (a, b) =>
      Number(a.level !== "base") - Number(b.level !== "base") ||
      (deps.difficulty(a.topicId) ?? 0) - (deps.difficulty(b.topicId) ?? 0) ||
      deps.order(a.topicId) - deps.order(b.topicId)
  );
  const indexOf = new Map(grammar.map((g, i) => [g.topicId, i]));

  const vocab: VocabSkill[] = [];
  const words = new Set<string>();
  for (const p of arr(o.phrases)) {
    const r = obj(p);
    const text = str(r.text);
    const k = text.toLowerCase();
    if (!text || words.has(k) || vocab.length >= MAX_PHRASES) continue;
    words.add(k);
    vocab.push({ kind: "vocab", text, zh: str(r.zh), example: str(r.example) });
  }

  // Sample: marks that point outside the topics, or aren't in the sentence, go.
  const sample: GoalSentence[] = [];
  for (const s of arr(o.sample)) {
    const r = obj(s);
    const en = str(r.en);
    if (!en) continue;
    const marks = arr(r.marks)
      .map((m) => obj(m))
      .map((m) => ({ text: str(m.text), skill: indexOf.get(str(m.topicId)) }))
      .filter((m): m is { text: string; skill: number } => !!m.text && m.skill !== undefined && en.includes(m.text));
    sample.push({ en, marks });
  }

  // A phrase without an example borrows the sample sentence it appears in.
  for (const v of vocab) {
    if (v.example) continue;
    const hit = sample.find((s) => s.en.toLowerCase().includes(v.text.toLowerCase()));
    if (hit) v.example = hit.en;
  }

  return {
    ok: {
      title: { en: str(o.title_en), zh: str(o.title_zh) },
      sample,
      skills: [...grammar, ...vocab],
      buddy: str(o.buddy),
      basis: arr(o.basis).map(str).filter(Boolean).slice(0, MAX_BASIS),
    },
  };
}
