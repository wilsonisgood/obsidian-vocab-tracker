import type { TodayItem } from "../../core/goals/today";
import type { OrbPageKind } from "../../core/buddy/orbPage";
import type { I18nKey } from "../../core/i18n";
import { liveTurns, type Thread, type Turn } from "../../core/model/thread";

// 規劃書 18 P2 §4.2: the floating Buddy orb — where it shows, where it sits,
// what it shows on its face. Pure, so it can be tested without a DOM.

export type OrbSide = "left" | "right";
export interface OrbPos {
  side: OrbSide;
  // 0 = top of the allowed range, 1 = bottom.
  yFrac: number;
}

export const DEFAULT_ORB_POS: OrbPos = { side: "right", yFrac: 0.8 };
export const ORB_SIZE = 52;
export const CLICK_SLOP = 5;
const EDGE_GAP = 12;
const TOP_GAP = 8;
const BOTTOM_GAP = 8;
// Keep clear of Obsidian's mobile toolbar.
const MOBILE_BOTTOM_GAP = 80;

export const POP_W = 360;
export const POP_H = 480;
const POP_GAP = 8;

function norm(p: string): string {
  return p.replace(/\/+$/, "");
}

// Notes in the vocab-list folder (but not the Buddy page itself) and the
// plugin's own standalone views. Your own notes never get the orb.
export function orbScope(input: { path?: string; viewType?: string; folder: string; buddyPath: string; viewTypes: readonly string[] }): boolean {
  if (input.viewType && input.viewTypes.includes(input.viewType)) return true;
  const { path } = input;
  const folder = norm(input.folder);
  if (!path || !folder) return false;
  if (path === input.buddyPath) return false;
  return path.startsWith(`${folder}/`) && path.endsWith(".md");
}

export function orbKey(mobile: boolean): string {
  return `buddy.orb.pos.${mobile ? "mobile" : "desktop"}`;
}

function yRange(h: number, size: number, mobile: boolean): { min: number; max: number } {
  const min = TOP_GAP;
  const max = Math.max(min, h - size - (mobile ? MOBILE_BOTTOM_GAP : BOTTOM_GAP));
  return { min, max };
}

// Where the orb was let go (x, y = its top-left) → the side it snaps to and
// its height as a fraction of the allowed range.
export function snapPosition(x: number, y: number, w: number, h: number, size: number, mobile: boolean): OrbPos {
  const side: OrbSide = x + size / 2 < w / 2 ? "left" : "right";
  const { min, max } = yRange(h, size, mobile);
  const yFrac = max === min ? 0 : Math.min(1, Math.max(0, (y - min) / (max - min)));
  return { side, yFrac };
}

export function placeOrb(pos: OrbPos, w: number, h: number, size: number, mobile: boolean): { left: number; top: number } {
  const { min, max } = yRange(h, size, mobile);
  const left = pos.side === "left" ? EDGE_GAP : Math.max(EDGE_GAP, w - size - EDGE_GAP);
  const top = Math.round(min + (max - min) * pos.yFrac);
  return { left, top };
}

// Clamp while dragging (the orb may go anywhere inside the safe area).
export function clampDrag(x: number, y: number, w: number, h: number, size: number, mobile: boolean): { left: number; top: number } {
  const { min, max } = yRange(h, size, mobile);
  return {
    left: Math.min(Math.max(EDGE_GAP, x), Math.max(EDGE_GAP, w - size - EDGE_GAP)),
    top: Math.min(Math.max(min, y), max),
  };
}

export function parseOrbPos(raw: string | null): OrbPos {
  if (!raw) return { ...DEFAULT_ORB_POS };
  try {
    const v = JSON.parse(raw) as Partial<OrbPos> | null;
    if (!v || (v.side !== "left" && v.side !== "right")) return { ...DEFAULT_ORB_POS };
    if (typeof v.yFrac !== "number" || !Number.isFinite(v.yFrac)) return { ...DEFAULT_ORB_POS };
    return { side: v.side, yFrac: Math.min(1, Math.max(0, v.yFrac)) };
  } catch {
    return { ...DEFAULT_ORB_POS };
  }
}

export function serializeOrbPos(pos: OrbPos): string {
  return JSON.stringify({ side: pos.side, yFrac: Math.round(pos.yFrac * 1000) / 1000 });
}

// The newest emoji the assistant answered with, else the letter B.
export function orbFace(thread: Thread | undefined): string {
  const turns = liveTurns(thread);
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === "assistant" && t.emoji) return t.emoji;
  }
  return "B";
}

// The red dot: how many of today's 3 things are still open.
export function badgeCount(today: readonly TodayItem[]): number {
  return today.filter((i) => !i.done).length;
}

export interface PopoverBox {
  left: number;
  top: number;
  width: number;
  height: number;
  // Mobile: a bottom sheet.
  sheet: boolean;
}

// The popover sits on the orb's side, above it when there is room, and never
// leaves the viewport. On mobile it is a bottom sheet, 78% high.
export function popoverPlacement(orb: { left: number; top: number; size: number; side: OrbSide }, w: number, h: number, mobile: boolean): PopoverBox {
  if (mobile) {
    const height = Math.round(h * 0.78);
    return { left: 0, top: h - height, width: w, height, sheet: true };
  }
  const width = Math.min(POP_W, w - 16);
  const height = Math.min(POP_H, h - 16);
  let left = orb.side === "right" ? orb.left + orb.size - width : orb.left;
  left = Math.min(Math.max(8, left), Math.max(8, w - width - 8));
  let top = orb.top - height - POP_GAP;
  if (top < 8) top = orb.top + orb.size + POP_GAP;
  top = Math.min(Math.max(8, top), Math.max(8, h - height - 8));
  return { left, top, width, height, sheet: false };
}

// 18b U1: the orb shows only what was asked from the orb, on this page,
// today (each question with its answer). The rest stays in the same
// Buddy thread; `hidden` counts the other live questions.
export function orbVisibleTurns(
  turns: readonly Turn[],
  pageKey: string,
  today: string,
  dayOf: (iso: string) => string
): { turns: Turn[]; hidden: number } {
  const live = turns.filter((t) => !t.deletedAt);
  const out: Turn[] = [];
  let hidden = 0;
  for (let i = 0; i < live.length; i++) {
    const turn = live[i];
    if (turn.role !== "user") continue;
    const mine = turn.ctx?.via === "orb" && turn.ctx.page === pageKey && dayOf(turn.at) === today;
    if (!mine) {
      hidden++;
      continue;
    }
    out.push(turn);
    const next = live[i + 1];
    if (next?.role === "assistant") {
      out.push(next);
      i++;
    }
  }
  return { turns: out, hidden };
}

// 18b U3: the opening buttons for a page nobody has talked on yet today.
export function orbStarters(kind: OrbPageKind): I18nKey[] {
  switch (kind) {
    case "grammar-map":
      return ["buddy.orb.start.goalProgress", "buddy.orb.start.weekFocus", "buddy.orb.start.stageHeavy"];
    case "grammar-topic":
      return ["buddy.orb.start.topicRemember", "buddy.orb.start.topicQuiz", "buddy.orb.start.topicGoal"];
    case "word":
      return ["buddy.orb.start.wordRemember", "buddy.orb.start.wordSentence"];
    default:
      return ["buddy.orb.start.todayFirst", "buddy.orb.start.stuck"];
  }
}
