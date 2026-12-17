import type { Component } from "obsidian";
import { t } from "../../../core/i18n";
import type { PracticeQuestion, ScenarioTrack } from "../../../core/model/practice";
import type { LearnEvent } from "../../../core/model/learner";
import type { AiStatus } from "../../../services/ai/AiService";
import type { MistakeExplainInput } from "../../../services/ai/tasks/mistakeExplain";
import { learnButton, learnErrorText } from "../learnUi";
import type { MountPlayer } from "./grammarTab";
import {
  explainInput,
  groupPracticeMistakes,
  mistakeDetail,
  mistakeKey,
  mistakeLine,
  needsExplanation,
  practiceMistakeCount,
} from "./mistakesPanelModel";
import type { PlayerHandle, PlayerQuestion } from "./playerTypes";
import type { ScenarioPracticeApi } from "./scenarioTypes";

// The shared 錯題區 of the scenario tabs (第十七波 Q; 常用字 now, 單字情境 and
// 混合 through deps.mountMistakes): a folded 「錯題區（n）」 whose groups (by
// error tag) are redone in place with the scenario player, answers going
// through `fromMistakes: true` so a right one resolves the mistake.

// 規劃書 19 §1.5: what opening a mistake needs beyond the question itself.
export interface MistakeExplainer {
  aiStatus(): AiStatus;
  // learner.learnEvents(): the newest "wrong" one says what was picked.
  events(): LearnEvent[];
  // learner.upsertPracticeQuestions([q]): the explanation is kept on the question.
  save(q: PracticeQuestion): void;
  write(input: MistakeExplainInput): Promise<string>;
}

export interface MistakesPanelDeps {
  // Without it a mistake opens with its details but no AI explanation.
  explain?: MistakeExplainer;
  api: ScenarioPracticeApi;
  // Without a track: the mistakes of every scenario track (混合).
  track?: ScenarioTrack;
  mountPlayer: MountPlayer;
  toPlayer(q: PracticeQuestion): PlayerQuestion;
}

export function renderMistakesPanel(
  el: HTMLElement,
  deps: MistakesPanelDeps,
  owner: Component
): { refresh(): void } {
  const { api } = deps;
  const box = el.createDiv({ cls: "vt-pr-mistakes" });
  let open = false;
  let redoKey: string | null = null;
  let redoHandle: PlayerHandle | null = null;
  let alive = true;
  // Mistakes opened in the list (kept across redraws) and the explanation
  // runs: in flight, or failed and waiting for 重試.
  const openIds = new Set<string>();
  const runs = new Map<string, { working: boolean; error: string }>();

  const toggle = box.createEl("button", {
    cls: "vt-pr-mistakes-toggle",
    attr: { type: "button", "aria-expanded": "false" },
  });
  const countEl = toggle.createSpan();
  const chevron = toggle.createSpan({ cls: "vt-pr-chevron", text: "›", attr: { "aria-hidden": "true" } });
  const body = box.createDiv({ cls: "vt-pr-mistakes-body is-hidden" });

  const groups = () => groupPracticeMistakes(api.mistakeQuestions(deps.track));
  const updateCount = () => countEl.setText(`${t("practice.mistakes.title")}（${practiceMistakeCount(groups())}）`);

  const closeRedo = () => {
    redoHandle?.unload();
    redoHandle = null;
  };

  // One mistake: a line that opens its details (原句 / 你選的 / 正確答案 /
  // 解釋). Only an opened mistake without an explanation asks the AI.
  const renderItem = (ul: HTMLElement, q0: PracticeQuestion) => {
    let q = q0;
    const li = ul.createEl("li", { cls: "vt-pr-mistake-item" });
    const line = li.createEl("button", {
      cls: "vt-pr-mistake-line",
      text: mistakeLine(q.text),
      attr: { type: "button", "aria-expanded": String(openIds.has(q.id)) },
    });
    const detail = li.createDiv({ cls: "vt-pr-mistake-detail" });
    detail.toggleClass("is-hidden", !openIds.has(q.id));

    const start = (d: ReturnType<typeof mistakeDetail>) => {
      const ex = deps.explain;
      if (!ex) return;
      runs.set(q.id, { working: true, error: "" });
      void (async () => {
        try {
          const explanation = await ex.write(explainInput(q, d));
          q = { ...q, explanation, updatedAt: new Date().toISOString() };
          ex.save(q);
          runs.delete(q.id);
        } catch (e) {
          runs.set(q.id, { working: false, error: learnErrorText(e) });
        }
        if (alive && detail.isConnected) fill();
      })();
    };

    const fill = () => {
      detail.empty();
      const d = mistakeDetail(q, deps.explain?.events() ?? []);
      const row = (label: string, value: string, cls = "") => {
        const r = detail.createDiv({ cls: "vt-pr-mistake-row" });
        r.createSpan({ cls: "vt-pr-mistake-label", text: label });
        r.createSpan({ cls: ["vt-pr-mistake-value", cls].filter(Boolean), text: value });
      };
      row(t("practice.mistakes.explain.original"), d.original);
      row(
        q.kind === "scramble" ? t("practice.mistakes.explain.givenOrder") : t("practice.mistakes.explain.given"),
        d.guessed ? t("practice.mistakes.explain.guessed") : d.given || t("practice.mistakes.explain.noGiven"),
        "is-wrong"
      );
      row(t("practice.mistakes.explain.correct"), d.correct, "is-right");
      const box = detail.createDiv({ cls: "vt-pr-mistake-explain", attr: { "aria-live": "polite" } });
      if (!needsExplanation(q)) {
        box.setText(d.explanation);
        return;
      }
      const ex = deps.explain;
      if (!ex) return;
      if (ex.aiStatus() !== "ready" && !runs.get(q.id)?.working) {
        box.addClass("is-muted");
        box.setText(t("practice.mistakes.explain.unavailable"));
        return;
      }
      const run = runs.get(q.id);
      if (!run) {
        start(d);
        box.addClass("is-muted");
        box.setText(t("practice.mistakes.explain.loading"));
      } else if (run.working) {
        box.addClass("is-muted");
        box.setText(t("practice.mistakes.explain.loading"));
      } else {
        box.addClass("is-error");
        box.createSpan({ text: run.error });
        learnButton(box, {
          label: t("practice.mistakes.explain.retry"),
          icon: "refresh-cw",
          ghost: true,
          onClick: () => {
            runs.delete(q.id);
            fill();
          },
        });
      }
    };

    if (openIds.has(q.id)) fill();
    line.addEventListener("click", () => {
      const nowOpen = !openIds.has(q.id);
      if (nowOpen) openIds.add(q.id);
      else openIds.delete(q.id);
      line.setAttr("aria-expanded", String(nowOpen));
      detail.toggleClass("is-hidden", !nowOpen);
      if (nowOpen) fill();
    });
  };

  const draw = () => {
    closeRedo();
    toggle.setAttr("aria-expanded", String(open));
    chevron.toggleClass("is-open", open);
    body.empty();
    body.toggleClass("is-hidden", !open);
    updateCount();
    if (!open) return;
    const list = groups();
    if (list.length === 0) body.createDiv({ cls: "vt-pr-empty", text: t("practice.mistakes.empty") });
    for (const g of list) {
      const group = body.createDiv({ cls: "vt-pr-mistake-group" });
      const row = group.createDiv({ cls: "vt-pr-mistake" });
      row.createSpan({ cls: "vt-pr-mistake-tag", text: g.label });
      row.createSpan({ cls: "vt-pr-mistake-count", text: t("practice.mistakes.count", { n: g.questions.length }) });
      // Every mistake of the group, one line each (第十八波 R).
      const list = group.createEl("ul", { cls: "vt-pr-mistake-list" });
      for (const q of g.questions) renderItem(list, q);
      const isOpen = redoKey === g.key;
      learnButton(row, {
        label: isOpen ? t("practice.mistakes.fold") : t("practice.mistakes.redo"),
        icon: isOpen ? "chevron-up" : "rotate-ccw",
        ghost: true,
        onClick: () => {
          redoKey = isOpen ? null : g.key;
          draw();
        },
      });
      if (isOpen) redoHandle = mountRedo(group.createDiv({ cls: "vt-pr-redo" }), g.key);
    }
  };

  // The player over the open mistakes of one group. What was answered or
  // skipped here isn't offered again this time, even if it stayed wrong.
  const mountRedo = (host: HTMLElement, key: string): PlayerHandle => {
    const done = new Set<string>();
    const byId = new Map<string, PracticeQuestion>();
    return deps.mountPlayer(
      host,
      {
        questions: () => {
          byId.clear();
          const out: PlayerQuestion[] = [];
          for (const q of api.mistakeQuestions(deps.track)) {
            if (mistakeKey(q) !== key || done.has(q.id) || q.kind === "scramble") continue;
            byId.set(q.id, q);
            out.push(deps.toPlayer(q));
          }
          return out;
        },
        emptyText: () => t("practice.mistakes.redoDone"),
        callbacks: {
          onAnswer: (a) => {
            done.add(a.question.id);
            const q = byId.get(a.question.id);
            if (q) api.answer(q, a.optionId, a.correct, { hinted: a.hinted, fromMistakes: true, ms: a.ms, qtype: a.question.kind });
            updateCount();
          },
          onSkip: (pq) => {
            done.add(pq.id);
            const q = byId.get(pq.id);
            if (q) api.skip(q);
            updateCount();
          },
        },
      },
      owner
    );
  };

  toggle.addEventListener("click", () => {
    open = !open;
    if (!open) redoKey = null;
    draw();
  });

  // A redraw under an open redo would throw away the round being played, so
  // while one is open only the count follows.
  const refresh = () => {
    if (!alive) return;
    if (redoKey) updateCount();
    else draw();
  };
  owner.register(api.events.on("pool:change", () => refresh()));
  owner.register(() => {
    alive = false;
    closeRedo();
  });
  draw();
  return { refresh };
}
