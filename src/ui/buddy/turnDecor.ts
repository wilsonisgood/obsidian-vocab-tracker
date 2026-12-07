import { quoteCard } from "../../core/learner/sharePick";
import { t } from "../../core/i18n";
import { resolveGoTo, type NavTarget } from "../../core/buddy/navTargets";
import type { QuestionRef, Turn } from "../../core/model/thread";

// 規劃書 18 P2: what the two buddy surfaces (the Buddy page and the orb)
// draw around a chat turn — the quote card above a question (shared
// reading, or the practice question it is about) and the 〔帶你去〕 buttons
// under an answer. Moved out of blocks/buddy.ts so both share it.

// Ideographic space between the word and its meaning.
const GAP = String.fromCharCode(0x3000);

export interface QuestionCardModel {
  tag: string;
  text: string;
  // Only once answered.
  result?: { given?: string; correct?: boolean; answer?: string };
  status: string;
}

// Pure: what the question card says. Choice-like text keeps its ____ blank.
export function questionCardModel(q: QuestionRef): QuestionCardModel {
  const tag = q.tag ?? (q.source === "flashcard" ? t("buddy.turn.flashcard") : "");
  if (!q.answered) return { tag, text: q.text, status: t("buddy.turn.notYet") };
  const status = q.correct === undefined ? "" : q.correct ? t("buddy.turn.right") : t("buddy.turn.wrong");
  return { tag, text: q.text, result: { given: q.given, correct: q.correct, answer: q.answer }, status };
}

export interface TurnPrefaceDeps {
  // Reserved for hosts that want to make the card clickable.
  onQuestion?(q: QuestionRef): void;
}

function questionCardEl(q: QuestionRef): HTMLElement {
  const m = questionCardModel(q);
  const el = createDiv({ cls: "vt-buddy-quote vt-buddy-qcard" });
  if (m.tag) el.createDiv({ cls: "vt-buddy-quote-head", text: m.tag });
  el.createDiv({ cls: "vt-buddy-quote-body", text: m.text });
  if (m.result) {
    const r = el.createDiv({ cls: `vt-buddy-qcard-result ${m.result.correct ? "is-right" : m.result.correct === false ? "is-wrong" : ""}` });
    if (m.result.given) r.createSpan({ text: `${t("buddy.turn.yours")}：${m.result.given}` });
    if (m.status) r.createSpan({ cls: "vt-buddy-qcard-verdict", text: m.status });
    if (m.result.answer && m.result.correct === false) r.createSpan({ text: `${t("buddy.turn.answer")}：${m.result.answer}` });
  } else el.createDiv({ cls: "vt-buddy-qcard-result", text: m.status });
  return el;
}

// 聊聊最近讀的: the picked word or paragraph; plus the practice question the
// turn was asked about.
export function buddyTurnPreface(turn: Turn, _deps: TurnPrefaceDeps = {}): HTMLElement | null {
  const q = turn.ctx?.question;
  const share = quoteCard(turn.shareSource);
  if (!share && !q) return null;
  const wrap = createDiv({ cls: "vt-buddy-preface" });
  if (share) {
    const el = wrap.createDiv({ cls: "vt-buddy-quote" });
    if (share.heading) el.createDiv({ cls: "vt-buddy-quote-head", text: share.heading });
    if (share.wordLine) {
      const line = el.createDiv({ cls: "vt-buddy-quote-body" });
      line.createEl("strong", { text: share.wordLine.word });
      if (share.wordLine.meaning) line.createSpan({ text: `${GAP}${share.wordLine.meaning}` });
    } else {
      const body = el.createDiv({ cls: "vt-buddy-quote-body" });
      for (const seg of share.body) {
        if (seg.hit) body.createEl("mark", { text: seg.text });
        else body.appendText(seg.text);
      }
    }
  }
  if (q) wrap.appendChild(questionCardEl(q));
  return wrap;
}

export interface GoToDeps {
  targets(): readonly NavTarget[];
  go(id: string): void;
}

// A row of 「↗ label」 buttons under a finished answer; null when the answer
// named nothing (or nothing the target list knows).
export function goToRow(turn: Turn, deps: GoToDeps): HTMLElement | null {
  if (turn.role !== "assistant" || turn.status !== "done" || !turn.goTo?.length) return null;
  const hits = resolveGoTo(turn.goTo, deps.targets());
  if (!hits.length) return null;
  const row = createDiv({ cls: "vt-buddy-goto" });
  for (const t of hits) {
    const b = row.createEl("button", { cls: "vt-buddy-goto-btn", text: `↗ ${t.label}`, attr: { type: "button", title: t.hint } });
    b.addEventListener("click", () => deps.go(t.id));
  }
  return row;
}
