import { joinWords, t as tr, type I18nKey } from "../../../core/i18n";
import { GRAMMAR_TOPICS, topicById } from "../../../core/grammar/catalog";
import type { ErrorTag, GrammarTopic } from "../../../core/model/grammar";
import { routeById, routeOf, ROUTES, stageMark } from "../../../core/grammar/routes";
import { routeScope } from "../../../core/grammar/practiceFilter";
import type { CefrLevel } from "../../../core/model/settings";
import { errorTagLabel } from "../../grammar/labels";
import {
  parseGrammarFilter,
  topicsInFilter,
  type GrammarFilter,
  type GrammarQuestionLike,
} from "../../grammar/practiceTypes";
import { selectedLabels, type FilterGroup, type FilterValue, type QuickPick } from "./filterBarModel";
import type { PlayerQuestion } from "./playerTypes";

// Pure logic of the 文法 practice tab (第十六波 H): the filter bar's value
// ⇄ GrammarFilter, quick picks, GrammarQuestion → PlayerQuestion, and the
// mistake groups. No DOM, so it's unit-tested.

export const SIGHTING_DAYS = 7;
export const REFILL_THRESHOLD = 4;

// ── Filter ⇄ chip value ─────────────────────────────────────────
//
// 規劃書 17: 路線 (single, none = 全部路線) → 關卡 (single, only with a
// route) → 主題 (multi). Legacy `stages` aren't shown as chips; touching
// the bar drops them.

export function filterToValue(f: GrammarFilter): FilterValue {
  const v: FilterValue = {};
  if (f.route) v.route = [f.route];
  if (f.route && f.step !== undefined) v.step = [String(f.step)];
  if (f.topics.length > 0) v.topic = [...f.topics];
  return v;
}

// The chips' value back to a filter. A 關卡 without its route, and topics
// outside the chosen route / stage (the chip changed under them), are
// dropped.
export function valueToFilter(v: FilterValue, level: CefrLevel | ""): GrammarFilter {
  void level;
  const f = parseGrammarFilter({ stages: [], topics: v.topic ?? [], route: v.route?.[0], step: v.step?.[0] !== undefined ? Number(v.step[0]) : undefined });
  const scope = routeScope(f);
  if (scope.length) {
    const ok = new Set(scope);
    f.topics = f.topics.filter((id) => ok.has(id));
  } else f.topics = f.topics.filter((id) => !!topicById(id));
  return f;
}

// The topics the 主題 chips list: the route / stage's, else all of them.
function shownTopics(f: GrammarFilter): GrammarTopic[] {
  const scope = routeScope(f);
  return scope.length ? scope.map((id) => topicById(id)).filter((t): t is GrammarTopic => !!t) : [...GRAMMAR_TOPICS];
}

export function grammarGroups(f: GrammarFilter, level: CefrLevel | ""): FilterGroup[] {
  void level;
  const groups: FilterGroup[] = [
    {
      id: "route",
      label: tr("practice.grammar.route"),
      multi: false,
      options: ROUTES.map((r) => ({ id: r.id, label: r.title })),
    },
  ];
  const r = f.route ? routeById(f.route) : undefined;
  if (r) {
    groups.push({
      id: "step",
      label: tr("practice.grammar.step"),
      multi: false,
      options: r.stages.map((s, i) => ({ id: String(i), label: `${stageMark(i)} ${s.title}` })),
    });
  }
  groups.push({
    id: "topic",
    label: tr("practice.grammar.topic"),
    multi: true,
    options: shownTopics(f).map((t) => ({ id: t.id, label: t.title })),
  });
  return groups;
}

export const SUMMARY_TOPICS_MAX = 3;

// 「說過去、現在、未來 › ③ 從過去到現在 · 全部主題」, 「全部路線 · 現在完成式、過去式」.
export function grammarSummary(f: GrammarFilter, level: CefrLevel | ""): string {
  void level;
  const r = f.route ? routeById(f.route) : undefined;
  let head = r ? r.title : tr("practice.grammar.allRoutes");
  if (r && f.step !== undefined && r.stages[f.step]) head += ` › ${stageMark(f.step)} ${r.stages[f.step].title}`;
  const named = shownTopics(f).filter((t) => f.topics.includes(t.id));
  let topics: string;
  if (named.length > SUMMARY_TOPICS_MAX) {
    topics = tr("practice.grammar.topicsMore", { list: joinWords(named.slice(0, SUMMARY_TOPICS_MAX).map((t) => t.title)), n: named.length });
  } else if (named.length) topics = joinWords(named.map((t) => t.title));
  else if (r) topics = tr("practice.grammar.allTopics");
  else if (f.stages.length) topics = tr("practice.grammar.topicCount", { n: topicsInFilter(f, level).length });
  else topics = tr("practice.grammar.byLevel");
  return `${head} · ${topics}`;
}

// ── Quick picks ─────────────────────────────────────────────────

// A filter covering exactly these topics; their route when they share one.
export function filterForTopics(ids: readonly string[]): GrammarFilter {
  const topics = [...new Set(ids)].filter((id) => !!topicById(id));
  const routes = new Set(topics.map((id) => routeOf(id)?.route.id));
  const f: GrammarFilter = { stages: [], topics };
  const only = routes.size === 1 ? [...routes][0] : undefined;
  if (only) f.route = only;
  return f;
}

// 「練這一關」: one stage of a route.
export function stageFilter(routeId: string, step: number): GrammarFilter {
  return parseGrammarFilter({ stages: [], topics: [], route: routeId, step });
}

// 本週讀到的: topic ids of sightings in the last SIGHTING_DAYS days.
export function recentSightingTopics(
  sightings: readonly { topicId: string; at: string }[],
  now: Date,
  days = SIGHTING_DAYS
): string[] {
  const since = now.getTime() - days * 24 * 60 * 60 * 1000;
  return [...new Set(sightings.filter((s) => Date.parse(s.at) >= since).map((s) => s.topicId))];
}

export interface QuickSources {
  weekTopics: string[];
  dueTopics: string[];
  weakTopics: string[];
}

// Only picks that would select something are offered.
export function grammarQuickPicks(src: QuickSources, level: CefrLevel | ""): QuickPick[] {
  void level;
  const pick = (id: string, label: I18nKey, ids: string[]): QuickPick[] =>
    filterForTopics(ids).topics.length > 0
      ? [{ id, label: tr(label), apply: () => filterToValue(filterForTopics(ids)) }]
      : [];
  return [
    ...pick("week", "practice.grammar.quickWeek", src.weekTopics),
    ...pick("due", "practice.grammar.quickDue", src.dueTopics),
    ...pick("weak", "practice.grammar.quickWeak", src.weakTopics),
  ];
}

// The reroute used by the topic page, map and sidebar: the filter that
// practices one topic. Null for an unknown topic.
export function topicFilter(topicId: string): GrammarFilter | null {
  const t = topicById(topicId);
  return t ? filterForTopics([t.id]) : null;
}

export interface PracticeRoute {
  setGrammarFilter?(f: GrammarFilter): void;
  openPractice?(track: "grammar"): void;
}

// Sets the grammar filter to the topic and opens the 文法 tab. False when
// the host didn't wire it (callers fall back to the old behaviour).
export function routeToPractice(route: PracticeRoute, topicId: string): boolean {
  const f = topicFilter(topicId);
  if (!f || !route.setGrammarFilter || !route.openPractice) return false;
  route.setGrammarFilter(f);
  route.openPractice("grammar");
  return true;
}

// ── GrammarQuestion → PlayerQuestion ────────────────────────────

const BLANK = /_{3,}/;

// choice and find-error only; blank / rewrite / translate (and anything
// malformed) give null — the tab skips those (fixed decision 1).
export function toPlayerQuestion(q: GrammarQuestionLike): PlayerQuestion | null {
  if (q.type !== "choice" && q.type !== "find-error") return null;
  const opts = [...new Set((q.options ?? []).filter((o) => o.trim() !== ""))];
  if (opts.length < 2 || !opts.includes(q.answer)) return null;
  const topic = topicById(q.topicId);
  const sc = q.scenario;
  const base = {
    id: q.id,
    ...(sc ? { scenarioId: sc.id, scene: sc.scene } : {}),
    ...(sc?.lead && sc.lead.length > 0 ? { lead: sc.lead.map((l) => ({ ...(l.speaker ? { speaker: l.speaker } : {}), text: l.text })) } : {}),
    ...(sc?.speaker ? { speaker: sc.speaker } : {}),
    options: opts.map((o) => ({ id: o, text: o })),
    answerId: q.answer,
    explanation: q.explanation,
    ...(q.distractors && Object.keys(q.distractors).length > 0 ? { optionNotes: q.distractors } : {}),
    ...(q.sentenceZh ? { sentenceZh: q.sentenceZh } : {}),
    tag: topic ? `${tr("practice.grammar.tag")} · ${topic.title}` : tr("practice.grammar.tag"),
  };
  if (q.type === "choice") {
    if ((q.stem.match(/_{3,}/g) ?? []).length !== 1) return null;
    return { ...base, kind: "choice", text: q.stem.replace(BLANK, "____") };
  }
  const fixed = q.accepted?.[0];
  const answered = fixed && q.stem.includes(q.answer) ? q.stem.replace(q.answer, fixed) : undefined;
  return { ...base, kind: "find-error", text: q.stem, ...(answered ? { answered } : {}) };
}

// ── Mistake groups ──────────────────────────────────────────────

export interface MistakeGroupView {
  errorTag: ErrorTag;
  label: string;
  questions: GrammarQuestionLike[];
  // The topic holding most of the group's questions (ties: the newest).
  topicId: string;
}

// api.mistakeQuestions() is newest first. Biggest group first; ties keep the
// order the groups first appear in. Questions the player can't show are
// left out.
export function groupMistakes(questions: readonly GrammarQuestionLike[]): MistakeGroupView[] {
  const groups = new Map<ErrorTag, GrammarQuestionLike[]>();
  for (const q of questions) {
    if (!toPlayerQuestion(q)) continue;
    const l = groups.get(q.errorTag);
    if (l) l.push(q);
    else groups.set(q.errorTag, [q]);
  }
  return [...groups.entries()]
    .map(([errorTag, qs]) => ({ errorTag, label: errorTagLabel(errorTag), questions: qs, topicId: topicOfQuestions(qs) }))
    .sort((a, b) => b.questions.length - a.questions.length);
}

export function topicOfQuestions(qs: readonly GrammarQuestionLike[]): string {
  const counts = new Map<string, number>();
  for (const q of qs) counts.set(q.topicId, (counts.get(q.topicId) ?? 0) + 1);
  let best = qs[0]?.topicId ?? "";
  for (const [id, n] of counts) if (n > (counts.get(best) ?? 0)) best = id;
  return best;
}

export function mistakeCount(groups: readonly MistakeGroupView[]): number {
  return groups.reduce((n, g) => n + g.questions.length, 0);
}
