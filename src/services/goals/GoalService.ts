import { TypedEmitter } from "../../core/events";
import { goalOrigin, liveGoals, type GoalRecord, type GoalWriting, type GoalSkill, type SkillStatus, type VocabSkill } from "../../core/goals/model";
import { GoalPlanError, parseGoalPlan, type GoalDraft, type GoalPlanResult } from "../../core/goals/parse";
import { presetById, presetGoal, presetGoalId } from "../../core/goals/presets";
import type { GoalProviders } from "../../core/goals/providers";
import type { VocabEntry } from "../../core/model/entry";
import { goalPlan, type GoalPlanInput } from "../ai/tasks/goalPlan";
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
  clock?: () => Date;
  newId?: () => string;
}

export interface GoalServiceEvents {
  // A goal to show: the grammar map switches to its tab and selects it.
  "goal:focus": string;
  // A preset's Buddy note was rewritten from the learner's record (busy).
  "goal:personalizing": { goalId: string; busy: boolean };
}

const PLAN_THREAD = "goal:plan";

export class GoalService {
  readonly events = new TypedEmitter<GoalServiceEvents>();
  private clock: () => Date;
  private newId: () => string;
  private pendingFocus: string | null = null;
  private personalizing = new Set<string>();
  private adding = new Set<string>();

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
