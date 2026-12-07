import { TypedEmitter } from "../../core/events";
import { goalOrigin, grammarSkills, liveGoals, vocabSkills, type GoalRecord, type GoalStage, type GoalWriting, type GoalSkill, type SkillStatus, type StageFeedback, type VocabSkill } from "../../core/goals/model";
import { GoalPlanError, parseGoalPlan, type GoalDraft, type GoalPlanResult } from "../../core/goals/parse";
import { presetById, presetGoal, presetGoalId } from "../../core/goals/presets";
import type { GoalProviders } from "../../core/goals/providers";
import { candidateLines, candidateWords, parseStagePlan, polyPromptList } from "../../core/goals/stagePlan";
import { canActivate, currentRound, newWordsPerDay, roundDone, type StagePlanOutcome, type StagePort, type WordStageState } from "../../core/goals/stages";
import { estimateKnown, placementSummary, tierSize, type PlacementResult } from "../../core/learner/placement";
import type { VocabEntry } from "../../core/model/entry";
import { goalPlan, type GoalPlanInput } from "../ai/tasks/goalPlan";
import { goalStages, type GoalStagesInput } from "../ai/tasks/goalStages";
import { goalRecap, RECAP_MAX, type GoalRecapInput } from "../ai/tasks/goalRecap";
import type { LearnAi } from "../learn/ports";

// 我的目標 (規劃書 17 M2, §8): reads and writes learner.json `goals`, asks
// goal.plan, and adds a goal's phrases to the vocab list through the
// plugin's own add-word flow. Knows grammar and vocabulary only through
// the providers and the deps below.

export interface GoalStorePort {
  ensureLoaded(): Promise<void>;
  goals(): readonly GoalRecord[];
  upsertGoal(g: GoalRecord): void;
}

export interface AddGoalWord {
  word: string;
  zh: string;
  example: string;
  origin: string;
}

export interface GoalServiceDeps {
  ai: LearnAi;
  store: GoalStorePort;
  providers(): GoalProviders;
  aiReady(): boolean;
  // What goal.plan needs to know about the learner.
  planContext(): Promise<Omit<GoalPlanInput, "goal" | "seedTopics">>;
  // catalog lookups for parseGoalPlan.
  difficulty(topicId: string): number | undefined;
  order(topicId: string): number;
  topicStatus(topicId: string): SkillStatus;
  // The plugin's add-word flow: dictionary fill, like, level tags. Returns
  // the entry (an existing one is only liked).
  addWord(w: AddGoalWord): Promise<VocabEntry | undefined>;
  // 規劃書 18: what goal.stages needs. Absent = staged goals are off.
  stagePlanner?: {
    placement(): PlacementResult | undefined;
    wordState(word: string): WordStageState;
    context(): Promise<{
      level: string;
      catalog: string;
      status: { mastered: string[]; learning: string[]; due: string[] };
      background: string;
      dailyMinutes: number;
      actualMinutes: number | null;
    }>;
  };
  // 規劃書 18 P3 §3-G: what goal.recap needs once a stage is done: the
  // practice record of the stage, the knowledge points met (cardsOfStage,
  // as text), and an optional note. Absent = no recaps.
  recapContext?(goalId: string, stageId: string): Promise<{ practices: string; cards: string; feedback?: string; background?: string }>;
  clock?: () => Date;
  newId?: () => string;
}

export interface GoalServiceEvents {
  // A goal to show: the grammar map switches to its tab and selects it.
  "goal:focus": string;
  // A preset's Buddy note was rewritten from the learner's record (busy).
  "goal:personalizing": { goalId: string; busy: boolean };
  // goal.stages is being asked (busy) or is back.
  "goal:planning": { goalId: string; busy: boolean };
  // Buddy is writing (busy) or has written a stage's recap.
  "goal:recapping": { goalId: string; stageId: string; busy: boolean };
}

const PLAN_THREAD = "goal:plan";
const STAGES_THREAD = "goal:stages";
const RECAP_THREAD = "goal:recap";

const clip = (s: string, n: number): string => Array.from(s.trim()).slice(0, n).join("");

export class GoalService implements StagePort {
  readonly events = new TypedEmitter<GoalServiceEvents>();
  private clock: () => Date;
  private newId: () => string;
  private pendingFocus: string | null = null;
  private personalizing = new Set<string>();
  private adding = new Set<string>();
  private planning = new Set<string>();
  private recapping = new Set<string>();

  constructor(private deps: GoalServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.newId ?? (() => `${this.clock().getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
  }

  ensureLoaded(): Promise<void> {
    return this.deps.store.ensureLoaded();
  }

  list(): GoalRecord[] {
    return liveGoals(this.deps.store.goals());
  }

  get(id: string): GoalRecord | undefined {
    return this.list().find((g) => g.id === id);
  }

  aiReady(): boolean {
    return this.deps.aiReady();
  }

  // ── Focus (go to a goal from elsewhere) ───────────────────────

  focus(goalId: string): void {
    this.pendingFocus = goalId;
    this.events.emit("goal:focus", goalId);
  }

  // The goal some other screen asked to show, once.
  takeFocus(): string | null {
    const id = this.pendingFocus;
    this.pendingFocus = null;
    return id;
  }

  // ── Create ────────────────────────────────────────────────────

  // A preset: created at once (or the existing one returned). With AI on,
  // Buddy's note is rewritten from the learner's record in the background
  // (Round 3 Q2); the topics and sample stay as written.
  createPreset(presetId: string): GoalRecord | undefined {
    const def = presetById(presetId);
    if (!def) return undefined;
    const existing = this.get(presetGoalId(presetId));
    if (existing) return existing;
    const stored = this.deps.store.goals().find((g) => g.id === presetGoalId(presetId));
    const fresh = presetGoal(def, this.clock());
    // Re-adding a deleted preset keeps its id: the tombstone is overwritten.
    const g = stored ? { ...fresh, createdAt: fresh.createdAt } : fresh;
    this.deps.store.upsertGoal(g);
    if (this.deps.aiReady()) void this.personalize(g.id);
    return g;
  }

  isPersonalizing(goalId: string): boolean {
    return this.personalizing.has(goalId);
  }

  private async personalize(goalId: string): Promise<void> {
    const g = this.get(goalId);
    if (!g || this.personalizing.has(goalId)) return;
    this.personalizing.add(goalId);
    this.events.emit("goal:personalizing", { goalId, busy: true });
    try {
      const seed = g.skills.flatMap((s) => (s.kind === "grammar" ? [s.topicId] : []));
      const r = await this.runPlan(g.text, seed);
      const cur = this.get(goalId);
      if (cur && "ok" in r && r.ok.buddy) {
        this.deps.store.upsertGoal({ ...cur, buddy: r.ok.buddy, basis: r.ok.basis, updatedAt: this.clock().toISOString() });
      }
    } catch (e) {
      console.error("Vocab Tracker: couldn't personalize the goal", e);
    } finally {
      this.personalizing.delete(goalId);
      this.events.emit("goal:personalizing", { goalId, busy: false });
    }
  }

  // 自己寫: asks goal.plan; nothing is saved (the modal shows a preview).
  // A plan that doesn't hold up is asked for once more.
  async plan(text: string, signal?: AbortSignal): Promise<GoalPlanResult> {
    return this.runPlan(text, undefined, signal);
  }

  private async runPlan(text: string, seedTopics: string[] | undefined, signal?: AbortSignal): Promise<GoalPlanResult> {
    const input: GoalPlanInput = { ...(await this.deps.planContext()), goal: text, ...(seedTopics ? { seedTopics } : {}) };
    const deps = { difficulty: this.deps.difficulty, order: this.deps.order, status: this.deps.topicStatus };
    let last: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await this.deps.ai.run(goalPlan, input, { threadId: PLAN_THREAD, signal });
      try {
        return parseGoalPlan(goalPlan.parse!(r), deps);
      } catch (e) {
        if (!(e instanceof GoalPlanError)) throw e;
        last = e;
      }
    }
    throw last;
  }

  cancelPlan(): void {
    this.deps.ai.cancel(PLAN_THREAD);
  }

  // Saves a previewed plan. `excluded`: indexes of skills the learner
  // unticked.
  createFromDraft(text: string, draft: GoalDraft, excluded: ReadonlySet<number> = new Set()): GoalRecord {
    const at = this.clock().toISOString();
    const g: GoalRecord = {
      id: this.newId(),
      source: "ai",
      text,
      title: draft.title.zh || draft.title.en ? draft.title : { en: "", zh: text.slice(0, 20) },
      sample: draft.sample,
      skills: draft.skills.map((s, i) => (excluded.has(i) ? { ...s, excluded: true } : s)),
      buddy: draft.buddy,
      basis: draft.basis,
      createdAt: at,
      updatedAt: at,
    };
    this.deps.store.upsertGoal(g);
    return g;
  }

  // 重新拆解: a fresh goal.plan replaces the sample and skills (answers are
  // untouched). Words already added keep their entryId by text.
  async replan(goalId: string, signal?: AbortSignal): Promise<GoalPlanResult> {
    const g = this.get(goalId);
    if (!g) throw new Error(`no goal ${goalId}`);
    const r = await this.plan(g.text, signal);
    if ("ok" in r) {
      const cur = this.get(goalId) ?? g;
      const known = new Map(cur.skills.flatMap((s) => (s.kind === "vocab" && s.entryId ? [[s.text.toLowerCase(), s.entryId] as const] : [])));
      const skills = r.ok.skills.map((s) => (s.kind === "vocab" && known.has(s.text.toLowerCase()) ? { ...s, entryId: known.get(s.text.toLowerCase()) } : s));
      this.deps.store.upsertGoal({
        ...cur,
        title: r.ok.title.zh || r.ok.title.en ? r.ok.title : cur.title,
        sample: r.ok.sample,
        skills,
        buddy: r.ok.buddy,
        basis: r.ok.basis,
        updatedAt: this.clock().toISOString(),
      });
    }
    return r;
  }

  // 寫寫看 (M3): one row per writing note; the newest score replaces the old
  // one of the same note.
  recordWriting(goalId: string, w: GoalWriting): void {
    const g = this.get(goalId);
    if (!g) return;
    const writings = [...(g.writings ?? []).filter((x) => x.notePath !== w.notePath), w];
    this.deps.store.upsertGoal({ ...g, writings, updatedAt: this.clock().toISOString() });
  }

  // ── Stages (規劃書 18) ────────────────────────────────────────

  isPlanning(goalId: string): boolean {
    return this.planning.has(goalId);
  }

  // The first round; a goal that already has stages gets its next round.
  async planStages(goalId: string): Promise<StagePlanOutcome> {
    const g = this.get(goalId);
    if (g?.stages?.length) return this.planNextRound(goalId);
    return this.planRound(goalId, false);
  }

  // Only once every stage of the current round is done; otherwise an error
  // and nothing is asked.
  async planNextRound(goalId: string): Promise<StagePlanOutcome> {
    return this.planRound(goalId, true);
  }

  private async planRound(goalId: string, next: boolean): Promise<StagePlanOutcome> {
    const g = this.get(goalId);
    const sp = this.deps.stagePlanner;
    if (!g) return { ok: false, reason: "error", message: "找不到這個目標" };
    if (!sp || !this.deps.aiReady()) return { ok: false, reason: "ai-off" };
    const placement = sp.placement();
    if (!placement) return { ok: false, reason: "no-placement" };
    if (!canActivate(this.list(), goalId)) return { ok: false, reason: "too-many-active" };
    if (next && !roundDone(g)) return { ok: false, reason: "error", message: "這一輪還沒做完" };
    if (this.planning.has(goalId)) return { ok: false, reason: "error", message: "正在排了" };
    this.planning.add(goalId);
    this.events.emit("goal:planning", { goalId, busy: true });
    try {
      return await this.askStages(g, sp, placement, next);
    } catch (e) {
      console.error("Vocab Tracker: couldn't plan the stages", e);
      return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
    } finally {
      this.planning.delete(goalId);
      this.events.emit("goal:planning", { goalId, busy: false });
    }
  }

  private async askStages(g: GoalRecord, sp: NonNullable<GoalServiceDeps["stagePlanner"]>, placement: PlacementResult, next: boolean): Promise<StagePlanOutcome> {
    const ctx = await sp.context();
    const existing = g.stages ?? [];
    const round = next ? currentRound(g) + 1 : 1;
    const groups = candidateWords(placement, sp.wordState);
    const candidates = new Set(groups.flatMap((x) => x.words));
    const taken = new Set(existing.flatMap((s) => s.practices.flatMap((p) => (p.kind === "vocab" ? p.words : []))));
    const est = estimateKnown(placement);
    const last = existing.filter((s) => s.round === round - 1);
    const input: GoalStagesInput = {
      goal: {
        text: g.text,
        title: g.title.zh || g.title.en,
        topicIds: grammarSkills(g).map((x) => x.skill.topicId),
        phrases: vocabSkills(g).map((x) => x.skill.text),
      },
      round,
      level: ctx.level,
      placement: placementSummary(placement),
      knownEstimate: Object.entries(est).map(([t, n]) => `${t} 約 ${n} 字（共 ${tierSize(t as keyof typeof est)}）`),
      dailyMinutes: ctx.dailyMinutes,
      actualMinutes: ctx.actualMinutes,
      lastRound: last.map((s) => ({ title: s.title, ...(s.feedback ? { feedback: s.feedback } : {}) })),
      candidates: candidateLines(groups),
      poly: polyPromptList(),
      catalog: ctx.catalog,
      status: ctx.status,
      background: ctx.background,
    };
    const weeklyWordCap = newWordsPerDay(ctx.dailyMinutes) * 7;
    let lastError = "AI 沒有排出可用的階段";
    for (let attempt = 0; attempt < 2; attempt++) {
      let raw: unknown;
      try {
        raw = goalStages.parse!(await this.deps.ai.run(goalStages, input, { threadId: STAGES_THREAD }));
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
      const parsed = parseStagePlan(raw, { round, startIndex: existing.length + 1, weeklyWordCap, taken, candidate: (w) => candidates.has(w), now: this.clock() });
      if (parsed.reject) return { ok: false, reason: "rejected", message: parsed.reject };
      if (!parsed.stages.length) continue;
      const cur = this.get(g.id);
      if (!cur) return { ok: false, reason: "error", message: "目標已經刪除" };
      this.deps.store.upsertGoal({ ...cur, stages: [...(cur.stages ?? []), ...parsed.stages], stagesNote: parsed.note || cur.stagesNote, updatedAt: this.clock().toISOString() });
      return { ok: true };
    }
    return { ok: false, reason: "error", message: lastError };
  }

  private updateStages(goalId: string, fn: (stages: GoalStage[], now: string) => GoalStage[] | null, extra: Partial<GoalRecord> = {}): void {
    const g = this.get(goalId);
    if (!g?.stages) return;
    const now = this.clock().toISOString();
    const stages = fn(g.stages, now);
    if (!stages) return;
    this.deps.store.upsertGoal({ ...g, ...extra, stages, updatedAt: now });
  }

  // 這週的量: the stage is done; the next one starts now.
  completeStage(goalId: string, stageId: string, feedback: StageFeedback): void {
    let completed = false;
    this.updateStages(goalId, (stages, now) => {
      const i = stages.findIndex((s) => s.id === stageId);
      if (i < 0 || stages[i].doneAt) return null;
      completed = true;
      return stages.map((s, j) => {
        if (j === i) return { ...s, doneAt: now, feedback };
        if (j > i && !s.startedAt && !s.doneAt && stages.slice(i + 1, j).every((x) => !!x.doneAt)) return { ...s, startedAt: now };
        return s;
      });
    });
    // The recap is written in the background; a failure never undoes the completion.
    if (completed && this.deps.recapContext && this.deps.aiReady()) void this.writeRecap(goalId, stageId);
  }

  isRecapping(goalId: string, stageId: string): boolean {
    return this.recapping.has(`${goalId}/${stageId}`);
  }

  // 階段小結 (規劃書 18 P3 §3-G): goal.recap for a finished stage, saved on
  // GoalStage.recap. When it was the last stage of its round, the same answer
  // also carries the round review, which replaces stagesNote. Never throws.
  async writeRecap(goalId: string, stageId: string): Promise<void> {
    const key = `${goalId}/${stageId}`;
    const g = this.get(goalId);
    const stages = g?.stages;
    const i = stages?.findIndex((s) => s.id === stageId) ?? -1;
    if (!g || !stages || i < 0 || !stages[i].doneAt || !this.deps.recapContext || this.recapping.has(key)) return;
    const stage = stages[i];
    const lastOfRound = stages.every((s) => s.round <= stage.round) && stages.filter((s) => s.round === stage.round).every((s) => !!s.doneAt);
    this.recapping.add(key);
    this.events.emit("goal:recapping", { goalId, stageId, busy: true });
    try {
      const ctx = await this.deps.recapContext(goalId, stageId);
      const next = stages[i + 1];
      const input: GoalRecapInput = {
        goal: { text: g.text, title: g.title.zh || g.title.en },
        stage: { title: stage.title, canDo: stage.canDo, ...(stage.feedback ? { feedback: stage.feedback } : {}) },
        practices: ctx.practices,
        cards: ctx.cards,
        ...(ctx.feedback ? { feedback: ctx.feedback } : {}),
        ...(ctx.background ? { background: ctx.background } : {}),
        ...(next && !next.doneAt ? { next: { title: next.title, canDo: next.canDo } } : {}),
        ...(lastOfRound
          ? { round: { n: stage.round, stages: stages.filter((s) => s.round === stage.round).map((s) => ({ title: s.title, ...(s.recap ? { recap: s.recap } : {}) })) } }
          : {}),
      };
      const out = goalRecap.parse!(await this.deps.ai.run(goalRecap, input, { threadId: RECAP_THREAD }));
      const recap = clip(out.recap, RECAP_MAX);
      const roundRecap = lastOfRound ? clip(out.roundRecap, RECAP_MAX) : "";
      const cur = this.get(goalId);
      if (!cur?.stages || (!recap && !roundRecap)) return;
      this.deps.store.upsertGoal({
        ...cur,
        ...(roundRecap ? { stagesNote: roundRecap } : {}),
        stages: cur.stages.map((s) => (s.id === stageId && recap ? { ...s, recap } : s)),
        updatedAt: this.clock().toISOString(),
      });
    } catch (e) {
      console.error("Vocab Tracker: couldn't write the stage recap", e);
    } finally {
      this.recapping.delete(key);
      this.events.emit("goal:recapping", { goalId, stageId, busy: false });
    }
  }

  // 延長: more days, not a failure.
  extendStage(goalId: string, stageId: string, days: number): void {
    const add = Math.round(days);
    if (!(add > 0)) return;
    this.updateStages(goalId, (stages) => (stages.some((s) => s.id === stageId) ? stages.map((s) => (s.id === stageId ? { ...s, extraDays: (s.extraDays ?? 0) + add } : s)) : null));
  }

  pause(goalId: string): void {
    const g = this.get(goalId);
    if (!g || g.pausedAt) return;
    const now = this.clock().toISOString();
    this.deps.store.upsertGoal({ ...g, pausedAt: now, updatedAt: now });
  }

  // False when three other goals are already going.
  resume(goalId: string): boolean {
    const g = this.get(goalId);
    if (!g) return false;
    if (!canActivate(this.list(), goalId)) return false;
    if (g.pausedAt) {
      const { pausedAt: _p, ...rest } = g;
      void _p;
      this.deps.store.upsertGoal({ ...rest, updatedAt: this.clock().toISOString() });
    }
    return true;
  }

  // ── Edit ──────────────────────────────────────────────────────

  delete(goalId: string): void {
    const g = this.get(goalId);
    if (!g) return;
    const at = this.clock().toISOString();
    this.deps.store.upsertGoal({ ...g, deletedAt: at, updatedAt: at });
  }

  // 調整內容: tick / untick skills, and add grammar topics (same route only;
  // the UI offers those).
  adjust(goalId: string, excluded: ReadonlySet<number>, addTopics: readonly string[] = []): void {
    const g = this.get(goalId);
    if (!g) return;
    const skills: GoalSkill[] = g.skills.map((s, i) => {
      const { excluded: _old, ...rest } = s;
      void _old;
      return excluded.has(i) ? ({ ...rest, excluded: true } as GoalSkill) : (rest as GoalSkill);
    });
    const have = new Set(skills.flatMap((s) => (s.kind === "grammar" ? [s.topicId] : [])));
    // Appended at the end: sample marks point at skills by index, so every
    // existing index has to stay where it is.
    for (const topicId of addTopics) {
      if (have.has(topicId)) continue;
      have.add(topicId);
      skills.push({ kind: "grammar", topicId, why: "", level: this.deps.topicStatus(topicId) === "mastered" ? "base" : "precise" });
    }
    this.deps.store.upsertGoal({ ...g, skills, updatedAt: this.clock().toISOString() });
  }

  // ── Vocabulary ────────────────────────────────────────────────

  isAdding(goalId: string, skillIndex: number): boolean {
    return this.adding.has(`${goalId}#${skillIndex}`);
  }

  // ＋ 加入: adds (or likes) the phrase, with the goal's example sentence and
  // `origin: goal:<id>`, then remembers the entry on the skill.
  async addVocab(goalId: string, skillIndex: number): Promise<VocabEntry | undefined> {
    const g = this.get(goalId);
    const s = g?.skills[skillIndex];
    if (!g || !s || s.kind !== "vocab") return undefined;
    const key = `${goalId}#${skillIndex}`;
    if (this.adding.has(key)) return undefined;
    this.adding.add(key);
    try {
      const entry = await this.deps.addWord({ word: s.text, zh: s.zh, example: s.example, origin: goalOrigin(goalId) });
      if (entry) this.setEntry(goalId, skillIndex, entry.id);
      return entry;
    } finally {
      this.adding.delete(key);
    }
  }

  // ＋ 全部加入: every phrase not in the vocab list yet, one at a time.
  async addAllVocab(goalId: string): Promise<number> {
    const g = this.get(goalId);
    if (!g) return 0;
    const vocab = this.deps.providers().vocab;
    let n = 0;
    for (const [i, s] of g.skills.entries()) {
      if (s.kind !== "vocab" || s.excluded || vocab.state(s) !== "none") continue;
      if (await this.addVocab(goalId, i)) n++;
    }
    return n;
  }

  private setEntry(goalId: string, skillIndex: number, entryId: string): void {
    const g = this.get(goalId);
    const s = g?.skills[skillIndex];
    if (!g || !s || s.kind !== "vocab" || s.entryId === entryId) return;
    const skills = g.skills.map((x, i) => (i === skillIndex ? ({ ...(x as VocabSkill), entryId } as VocabSkill) : x));
    this.deps.store.upsertGoal({ ...g, skills, updatedAt: this.clock().toISOString() });
  }
}
