import { describe, expect, it } from "vitest";
import {
  acceptAnswerMs,
  AnswerTimer,
  answerPace,
  MAX_ANSWER_MS,
  paceLines,
  PACE_WINDOW,
  stampPace,
} from "../../../src/core/learner/answerPace";
import type { LearnEvent } from "../../../src/core/model/learner";

let n = 0;
const ev = (ms: number | undefined, qtype = "choice"): LearnEvent => ({
  id: `e${++n}`,
  at: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(),
  track: "grammar",
  focus: { kind: "grammar-objective", id: "past-simple/regular" },
  result: "correct",
  qtype,
  ...(ms !== undefined ? { ms } : {}),
});

describe("AnswerTimer", () => {
  it("times a question; leaving the app or 3+ minutes spoils it", () => {
    const t = new AnswerTimer();
    t.start("q1", 1000);
    t.start("q1", 5000); // same question re-rendered: keeps the start
    expect(t.stop("q1", 9000)).toBe(8000);
    t.start("q2", 0);
    t.interrupt();
    expect(t.stop("q2", 1000)).toBeUndefined();
    t.start("q3", 0);
    expect(t.stop("q3", MAX_ANSWER_MS + 1)).toBeUndefined();
    expect(t.stop("other", 10)).toBeUndefined();
  });
});

describe("acceptAnswerMs", () => {
  it("drops missing, too long, and over 5× the type's average once 15 answers exist", () => {
    expect(acceptAnswerMs(undefined, "choice", [])).toBeUndefined();
    expect(acceptAnswerMs(1000, undefined, [])).toBeUndefined();
    expect(acceptAnswerMs(MAX_ANSWER_MS + 1, "choice", [])).toBeUndefined();
    const few = Array.from({ length: PACE_WINDOW - 1 }, () => ev(2000));
    expect(acceptAnswerMs(60_000, "choice", few)).toBe(60_000);
    const full = Array.from({ length: PACE_WINDOW }, () => ev(2000));
    expect(acceptAnswerMs(10_000, "choice", full)).toBe(10_000);
    expect(acceptAnswerMs(10_001, "choice", full)).toBeUndefined();
    // another type's average doesn't apply
    expect(acceptAnswerMs(60_000, "find-error", full)).toBe(60_000);
  });

  it("stampPace writes qtype always, ms only when it counts", () => {
    const e = ev(undefined);
    delete e.qtype;
    stampPace(e, { ms: 1234.4, qtype: "paraphrase" }, []);
    expect(e).toMatchObject({ qtype: "paraphrase", ms: 1234 });
    const f = ev(undefined);
    delete f.qtype;
    stampPace(f, { qtype: "choice" }, []);
    expect(f.qtype).toBe("choice");
    expect(f.ms).toBeUndefined();
  });
});

describe("answerPace", () => {
  it("averages the latest 15 per type and the 15 before", () => {
    const events = [...Array.from({ length: 15 }, () => ev(19_000)), ...Array.from({ length: 15 }, () => ev(14_000)), ev(undefined), ev(5000, "find-error")];
    const pace = answerPace(events);
    expect(pace[0]).toEqual({ qtype: "choice", avgMs: 14_000, n: 15, prevAvgMs: 19_000 });
    expect(pace[1]).toEqual({ qtype: "find-error", avgMs: 5000, n: 1 });
    expect(paceLines(pace)).toEqual(["選填空：最近 15 題平均 14 秒（上一組 19 秒）", "找錯：最近 1 題平均 5 秒"]);
    expect(answerPace([])).toEqual([]);
  });
});
