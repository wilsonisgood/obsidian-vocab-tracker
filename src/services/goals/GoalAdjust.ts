import type { GoalRecord, GoalStage, StagePractice } from "../../core/goals/model";
import { goalAdjust } from "../ai/tasks/buddy";
import type { LearnAi } from "../learn/ports";
import type { GoalStorePort } from "./GoalService";

// 規劃書 18 P3 §6 跟 Buddy 改目標: the learner says "Stage 2 太重了" on the
// goal preview, Buddy proposes changes (goal.adjust), and only after 「好」
// do they apply — and only to stages that have not started. Edits go
// straight through GoalStorePort.upsertGoal.

export interface AdjustChange {
  stageId: string;
  title?: string;
  canDo?: string;
  days?: number;
  addWords?: string[];
  removeWords?: string[];
  topicIds?: string[];
}
export interface AdjustProposal {
  reply: string;
  changes: AdjustChange[];
}
export type AdjustApply = { ok: true; changed: string[] } | { ok: false; reason: "no-goal" | "nothing" };

export interface GoalAdjustDeps {
  ai: LearnAi;
  store: GoalStorePort;
  aiReady(): boolean;
  // `id — title（pattern）` lines for the prompt.
  catalog(): string;
  hasTopic(topicId: string): boolean;
  clock?: () => Date;
}

const THREAD = "goal:adjust";
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// Forgiving: a reply with no changes is fine; null when no JSON at all.
export function parseAdjust(text: string): AdjustProposal | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  const changes: AdjustChange[] = [];
  for (const c of Array.isArray(raw.changes) ? raw.changes : []) {
    if (!isObj(c) || !str(c.stageId)) continue;
    const ch: AdjustChange = { stageId: str(c.stageId) };
    if (str(c.title)) ch.title = str(c.title);
    if (str(c.canDo)) ch.canDo = str(c.canDo);
    if (typeof c.days === "number" && Number.isFinite(c.days)) ch.days = c.days;
    if (strs(c.addWords).length) ch.addWords = strs(c.addWords);
    if (strs(c.removeWords).length) ch.removeWords = strs(c.removeWords);
    if (Array.isArray(c.topicIds)) ch.topicIds = strs(c.topicIds);
    changes.push(ch);
  }
  return { reply: str(raw.reply), changes };
}

function practiceText(p: StagePractice): string {
  if (p.kind === "vocab") return `單字：${p.words.join(", ") || "（無）"}`;
  if (p.kind === "poly") return `多義字：${p.senseIds.join(", ")}`;
  if (p.kind === "grammar") return `文法：${p.topicIds.join(", ")}`;
  return `作品：${p.prompt}`;
}

// The goal and its stages as the prompt's 〔目標〕 block.
export function adjustGoalText(g: GoalRecord): string {
  const lines = [`${g.title.zh || g.title.en || g.text}`];
  for (const s of g.stages ?? []) {
    const state = s.doneAt ? "已完成" : s.startedAt ? "已開始" : "未開始";
    lines.push(`- ${s.id}（${state}）${s.title}｜學完能${s.canDo}｜${s.days} 天｜${s.practices.map(practiceText).join("；")}`);
  }
  return lines.join("\n");
}

const unstarted = (s: GoalStage) => !s.startedAt && !s.doneAt;

export class GoalAdjust {
  constructor(private deps: GoalAdjustDeps) {}

  ready(): boolean {
    return this.deps.aiReady();
  }

  // Asks Buddy; nothing is changed yet. Changes naming a started, finished
  // or unknown stage are dropped here, so the card never offers them.
  async propose(goalId: string, say: string, signal?: AbortSignal): Promise<AdjustProposal | null> {
    const g = this.deps.store.goals().find((x) => x.id === goalId && !x.deletedAt);
    if (!g?.stages?.length || !say.trim() || !this.deps.aiReady()) return null;
    const r = await this.deps.ai.run(goalAdjust, { goal: adjustGoalText(g), say, catalog: this.deps.catalog() }, { threadId: THREAD, signal });
    const p = parseAdjust(goalAdjust.parse!(r));
    if (!p) return null;
    const ok = new Set(g.stages.filter(unstarted).map((s) => s.id));
    return { reply: p.reply, changes: p.changes.filter((c) => ok.has(c.stageId)) };
  }

  // Applies the accepted changes; returns the stage ids that really changed.
  apply(goalId: string, changes: readonly AdjustChange[]): AdjustApply {
    const g = this.deps.store.goals().find((x) => x.id === goalId && !x.deletedAt);
    if (!g?.stages) return { ok: false, reason: "no-goal" };
    const changed: string[] = [];
    const stages = g.stages.map((s) => {
      const c = changes.find((x) => x.stageId === s.id);
      if (!c || !unstarted(s)) return s;
      const next = this.applyOne(s, c);
      if (next !== s) changed.push(s.id);
      return next;
    });
    if (!changed.length) return { ok: false, reason: "nothing" };
    this.deps.store.upsertGoal({ ...g, stages, updatedAt: (this.deps.clock ?? (() => new Date()))().toISOString() });
    return { ok: true, changed };
  }

  private applyOne(s: GoalStage, c: AdjustChange): GoalStage {
    const next: GoalStage = { ...s, practices: s.practices.map((p) => ({ ...p }) as StagePractice) };
    let dirty = false;
    if (c.title && c.title !== s.title) {
      next.title = c.title;
      dirty = true;
    }
    if (c.canDo && c.canDo !== s.canDo) {
      next.canDo = c.canDo;
      dirty = true;
    }
    if (c.days !== undefined) {
      const days = Math.min(14, Math.max(3, Math.round(c.days)));
      if (days !== s.days) {
        next.days = days;
        dirty = true;
      }
    }
    const vocab = next.practices.find((p): p is Extract<StagePractice, { kind: "vocab" }> => p.kind === "vocab");
    if (c.removeWords?.length && vocab) {
      const drop = new Set(c.removeWords.map((w) => w.toLowerCase()));
      const kept = vocab.words.filter((w) => !drop.has(w));
      if (kept.length !== vocab.words.length) {
        vocab.words = kept;
        dirty = true;
      }
    }
    if (c.addWords?.length) {
      const add = c.addWords.map((w) => w.toLowerCase()).filter((w) => /^[a-z][a-z' -]*$/.test(w));
      if (add.length) {
        const target = vocab ?? (next.practices.push({ kind: "vocab", words: [] }), next.practices[next.practices.length - 1] as Extract<StagePractice, { kind: "vocab" }>);
        for (const w of add) {
          if (!target.words.includes(w)) {
            target.words.push(w);
            dirty = true;
          }
        }
      }
    }
    if (c.topicIds) {
      const ids = [...new Set(c.topicIds.filter((id) => this.deps.hasTopic(id)))];
      const cur = next.practices.find((p): p is Extract<StagePractice, { kind: "grammar" }> => p.kind === "grammar");
      if (ids.length) {
        if (cur) {
          if (cur.topicIds.join() !== ids.join()) {
            cur.topicIds = ids;
            dirty = true;
          }
        } else {
          next.practices.push({ kind: "grammar", topicIds: ids });
          dirty = true;
        }
      }
    }
    // A stage never ends up with nothing to practise.
    next.practices = next.practices.filter((p) => !(p.kind === "vocab" && !p.words.length) || s.practices.length === 1);
    if (!next.practices.length) return s;
    return dirty ? next : s;
  }
}
