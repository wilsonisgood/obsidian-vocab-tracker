import type { GoalRecord, GoalWriting } from "../../core/goals/model";
import {
  applyGradeToNote,
  buildBrief,
  buildWriteNote,
  extractWork,
  goalIdOfNote,
  parseWriteGrade,
  writeNoteName,
  writeTopics,
  type WriteGrade,
} from "../../core/goals/write";
import { localDayOf } from "../../core/learner/reading";
import { writeGrade } from "../ai/tasks/writeGrade";
import type { LearnAi } from "../learn/ports";

// 我的目標 M3 寫寫看 (規劃書 17 §2.6): creates a goal's writing note, grades
// the 「我的作品」 in it with write.grade and writes the result back into
// 「## 批改紀錄」 only. Knows the vault and the goals through ports.

export interface GoalWriteVaultPort {
  exists(path: string): boolean;
  create(path: string, content: string): Promise<void>;
  process(path: string, fn: (text: string) => string): Promise<unknown>;
  read(path: string): Promise<string | null>;
  // Paths of the files directly inside `folder` (empty when it's missing).
  list(folder: string): string[];
}

export interface GoalWriteGoalsPort {
  get(id: string): GoalRecord | undefined;
  recordWriting(goalId: string, w: GoalWriting): void;
}

export interface GoalWriteDeps {
  ai: LearnAi;
  aiReady: () => boolean;
  vault: GoalWriteVaultPort;
  folder: () => string;
  goals: GoalWriteGoalsPort;
  topicTitle: (id: string) => string | undefined;
  now?: () => Date;
}

export type SubmitResult = "graded" | "empty" | "no-ai" | "busy" | "no-goal" | "failed";

const pad = (n: number) => String(n).padStart(2, "0");

// "YYYY-MM-DD HH:mm"
export function minuteStamp(d: Date): string {
  return `${localDayOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export class GoalWriteService {
  private running = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(private deps: GoalWriteDeps) {}

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  isBusy(path: string): boolean {
    return this.running.has(path);
  }

  read(path: string): Promise<string | null> {
    return this.deps.vault.read(path);
  }

  aiReady(): boolean {
    return this.deps.aiReady();
  }

  // The newest writing note of the goal, or a new one. Null when the goal is gone.
  async openOrCreate(goalId: string): Promise<string | null> {
    const goal = this.deps.goals.get(goalId);
    if (!goal) return null;
    const folder = this.deps.folder();
    const found: string[] = [];
    for (const path of this.deps.vault.list(folder)) {
      if (!path.endsWith(".md")) continue;
      const text = await this.deps.vault.read(path);
      if (text && goalIdOfNote(text) === goalId) found.push(path);
    }
    // File names start with the day, so the last one by name is the newest.
    if (found.length) return found.sort().pop() ?? null;
    const name = writeNoteName(localDayOf(this.now()), goal);
    const base = (folder ? `${folder}/${name}` : name).replace(/\.md$/, "");
    let path = `${base}.md`;
    for (let i = 2; this.deps.vault.exists(path); i++) path = `${base} ${i}.md`;
    await this.deps.vault.create(path, buildWriteNote(goal, this.deps.topicTitle));
    return path;
  }

  async submit(path: string): Promise<SubmitResult> {
    if (this.running.has(path)) return "busy";
    if (!this.deps.aiReady()) return "no-ai";
    const text = await this.deps.vault.read(path);
    const goal = text ? this.deps.goals.get(goalIdOfNote(text) ?? "") : undefined;
    if (!text || !goal) return "no-goal";
    const work = extractWork(text);
    if (!work) return "empty";
    const topics = writeTopics(goal, this.deps.topicTitle);
    this.running.add(path);
    this.emit();
    try {
      const r = await this.deps.ai.run(writeGrade, { brief: buildBrief(goal, topics), work }, { threadId: `goal:write:${goal.id}` });
      const grade: WriteGrade = parseWriteGrade(writeGrade.parse!(r), new Set(topics.map((t) => t.id)));
      const at = this.now();
      // vault.process hands over the note as it is now; only 「## 批改紀錄」 changes.
      await this.deps.vault.process(path, (cur) =>
        applyGradeToNote(cur, grade, { stamp: minuteStamp(at), titleOf: this.deps.topicTitle })
      );
      this.deps.goals.recordWriting(goal.id, { notePath: path, at: at.toISOString(), score: grade.total });
      return "graded";
    } catch (e) {
      console.error("Vocab Tracker: write.grade failed", e);
      return "failed";
    } finally {
      this.running.delete(path);
      this.emit();
    }
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}
