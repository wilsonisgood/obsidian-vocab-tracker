import type { NavTarget } from "../../core/buddy/navTargets";
import type { Thread, Turn } from "../../core/model/thread";
import type { StageBarView } from "./stageBar";
import type { NotebookDeps } from "./notebook";

// 規劃書 18 P2: what the Buddy page cannot reach by itself (navigation, the
// stage bar's data, the 喜歡／少一點 vote). main.ts installs these; with none
// installed the page simply draws without those parts.
export interface BuddyPageHooks {
  stageBar(): StageBarView;
  navTargets(): readonly NavTarget[];
  go(id: string): void;
  openSettings(): void;
  // 規劃書 18 P3: the 整理 tab.
  notebook?(): NotebookDeps;
  voteSurprise(threadId: string, turnId: string, verdict: "like" | "less"): void;
}

let hooks: BuddyPageHooks | null = null;

export function setBuddyPageHooks(h: BuddyPageHooks | null): void {
  hooks = h;
}

export function buddyPageHooks(): BuddyPageHooks | null {
  return hooks;
}

// The emoji of the newest live answer that has one (the avatar; same as the orb).
export function latestEmoji(thread: Pick<Thread, "turns"> | undefined): string | undefined {
  const turns: readonly Pick<Turn, "role" | "emoji" | "deletedAt">[] = thread?.turns ?? [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn.role === "assistant" && !turn.deletedAt && turn.emoji) return turn.emoji;
  }
  return undefined;
}
