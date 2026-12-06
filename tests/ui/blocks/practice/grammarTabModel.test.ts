import { beforeEach, describe, expect, it } from "vitest";
import { GRAMMAR_TOPICS, topicById } from "../../../../src/core/grammar/catalog";
import { routeById, routeOf, routeTopicIds } from "../../../../src/core/grammar/routes";
import { setLocale } from "../../../../src/core/i18n";
import {
  filterForTopics,
  filterToValue,
  grammarGroups,
  grammarQuickPicks,
  grammarSummary,
  groupMistakes,
  mistakeCount,
  recentSightingTopics,
  routeToPractice,
  stageFilter,
  toPlayerQuestion,
  topicFilter,
  valueToFilter,
} from "../../../../src/ui/blocks/practice/grammarTabModel";
import type { GrammarQuestionLike } from "../../../../src/ui/grammar/practiceTypes";

beforeEach(() => setLocale("zh-TW"));

const s1 = GRAMMAR_TOPICS.filter((t) => t.stage === 1);
const s2 = GRAMMAR_TOPICS.filter((t) => t.stage === 2);

const q = (over: Partial<GrammarQuestionLike>): GrammarQuestionLike => ({
  id: "q1",
  topicId: s1[0].id,
  objectiveId: "o",
  type: "choice",
  stem: "She ____ to school every day.",
  options: ["go", "goes"],
  answer: "goes",
  explanation: "第三人稱單數加 -es。",
  errorTag: "agreement",
  ...over,
} as GrammarQuestionLike);

describe("toPlayerQuestion", () => {
  it("turns a choice question into a PlayerQuestion", () => {
    const pq = toPlayerQuestion(
      q({
        distractors: { go: "主詞是 she。" },
        sentenceZh: "她每天上學。",
        scenario: { id: "sc1", scene: "在教室", seq: 1, speaker: "Amy", lead: [{ speaker: "Ben", text: "Hi!" }, { text: "Morning." }] },
      })
    );
    expect(pq).toMatchObject({
      id: "q1",
      kind: "choice",
      text: "She ____ to school every day.",
      answerId: "goes",
      options: [{ id: "go", text: "go" }, { id: "goes", text: "goes" }],
      optionNotes: { go: "主詞是 she。" },
      sentenceZh: "她每天上學。",
      scenarioId: "sc1",
      scene: "在教室",
      speaker: "Amy",
      lead: [{ speaker: "Ben", text: "Hi!" }, { text: "Morning." }],
    });
    expect(pq?.tag).toBe(`文法 · ${s1[0].title}`);
  });

  it("normalises a longer blank to ____ and rejects stems without exactly one", () => {
    expect(toPlayerQuestion(q({ stem: "She ______ home." }))?.text).toBe("She ____ home.");
    expect(toPlayerQuestion(q({ stem: "She goes home." }))).toBeNull();
    expect(toPlayerQuestion(q({ stem: "A ____ b ____ c." }))).toBeNull();
  });

  it("find-error: options are fragments and `answered` is the corrected sentence", () => {
    const pq = toPlayerQuestion(
      q({
        type: "find-error",
        stem: "He have a dog.",
        options: ["He", "have", "a dog"],
        answer: "have",
        accepted: ["has"],
      })
    );
    expect(pq).toMatchObject({ kind: "find-error", text: "He have a dog.", answerId: "have", answered: "He has a dog." });
    expect(toPlayerQuestion(q({ type: "find-error", stem: "He have a dog.", options: ["He", "have"], answer: "have" }))?.answered).toBeUndefined();
  });

  it("leaves blank, rewrite and translate out, and malformed choices", () => {
    expect(toPlayerQuestion(q({ type: "blank" }))).toBeNull();
    expect(toPlayerQuestion(q({ type: "rewrite" }))).toBeNull();
    expect(toPlayerQuestion(q({ type: "translate" }))).toBeNull();
    expect(toPlayerQuestion(q({ options: ["go"] }))).toBeNull();
    expect(toPlayerQuestion(q({ answer: "went" }))).toBeNull();
  });
});

describe("filter chips", () => {
  const time = routeById("time")!;
  const perfect = time.stages[2].topicIds;

  it("round-trips a route filter and drops topics outside the route / stage", () => {
    const f = { stages: [], topics: [perfect[0], "be-verb"], routes: ["time"], steps: ["time/3"] };
    expect(valueToFilter(filterToValue(f), "")).toEqual({ stages: [], topics: [perfect[0]], routes: ["time"], steps: ["time/3"] });
    // 關卡 of a route that was unticked go with it
    expect(valueToFilter({ route: ["cond"], step: ["time/3", "cond/2"] }, "")).toEqual({ stages: [], topics: [], routes: ["cond"], steps: ["cond/2"] });
    expect(filterToValue({ stages: [], topics: [] })).toEqual({});
    // a stage without its route is dropped
    expect(valueToFilter({ step: ["time/1"] }, "")).toEqual({ stages: [], topics: [] });
    // legacy stages never come back from the chips
    expect(filterToValue({ stages: [2], topics: [] })).toEqual({});
  });

  it("offers routes and stages as multi-select, the chosen routes' stages, and their topics", () => {
    const all = grammarGroups({ stages: [], topics: [] }, "");
    expect(all.map((x) => x.id)).toEqual(["route", "topic"]);
    expect(all[0].options).toHaveLength(11);
    expect(all[1].options).toHaveLength(85);
    expect(all[0].multi).toBe(true);
    const g = grammarGroups({ stages: [], topics: [], routes: ["time"] }, "");
    expect(g.map((x) => x.id)).toEqual(["route", "step", "topic"]);
    expect(g[1].multi).toBe(true);
    expect(g[1].options.map((o) => o.label)[2]).toBe("③ 從過去到現在");
    expect(g[2].options.length).toBe(routeTopicIds(time).length);
    const st = grammarGroups({ stages: [], topics: [], routes: ["time"], steps: ["time/3"] }, "");
    expect(st[2].options.map((o) => o.id)).toEqual(perfect);
    const two = grammarGroups({ stages: [], topics: [], routes: ["time", "cond"] }, "");
    expect(two[1].options).toHaveLength(5 + 3);
    expect(two[1].options[2].label).toBe("說過去、現在、未來 ③ 從過去到現在");
  });

  it("summarises the filter without 基礎／中級／進階", () => {
    expect(grammarSummary({ stages: [], topics: [], routes: ["time"] }, "")).toBe("說過去、現在、未來 · 全部主題");
    expect(grammarSummary({ stages: [], topics: [], routes: ["time"], steps: ["time/3"] }, "")).toBe("說過去、現在、未來 › ③ 從過去到現在 · 全部主題");
    expect(grammarSummary({ stages: [], topics: [], routes: ["time", "cond"] }, "")).toBe("說過去、現在、未來、條件與假設 · 全部主題");
    const [a, b] = perfect.map((id) => topicById(id)!.title);
    expect(grammarSummary({ stages: [], topics: perfect.slice(0, 2) }, "")).toBe(`全部路線 · ${a}、${b}`);
    expect(grammarSummary({ stages: [], topics: [] }, "")).toBe("全部路線 · 依程度挑主題");
    expect(grammarSummary({ stages: [1], topics: [] }, "")).toBe(`全部路線 · ${s1.length} 個主題`);
    const many = s1.slice(0, 5).map((t) => t.id);
    expect(grammarSummary({ stages: [], topics: many }, "")).toMatch(/等 5 個主題$/);
    for (const f of [{ stages: [1 as const], topics: [] }, { stages: [], topics: [] }]) expect(grammarSummary(f, "")).not.toMatch(/基礎|中級|進階/);
  });
});

describe("quick picks", () => {
  it("builds a filter from topic ids and offers only non-empty picks", () => {
    expect(filterForTopics([s1[0].id, s2[0].id, "nope", s1[0].id])).toEqual({ stages: [], topics: [s1[0].id, s2[0].id] });
    // one shared route: the filter names it
    expect(filterForTopics(["past-simple", "present-simple"])).toEqual({ stages: [], topics: ["past-simple", "present-simple"], routes: ["time"] });
    const picks = grammarQuickPicks({ weekTopics: [s1[0].id], dueTopics: [], weakTopics: [s2[0].id] }, "");
    expect(picks.map((p) => p.label)).toEqual(["本週讀到的", "上次錯的"]);
    expect(picks[1].apply({})).toEqual({ route: [routeOf(s2[0].id)!.route.id], topic: [s2[0].id] });
  });

  it("練這一關 practises one stage", () => {
    expect(stageFilter("time", 2)).toEqual({ stages: [], topics: [], routes: ["time"], steps: ["time/3"] });
    expect(stageFilter("time", 9)).toEqual({ stages: [], topics: [], routes: ["time"] });
  });

  it("keeps sightings from the last 7 days", () => {
    const now = new Date("2026-10-13T00:00:00Z");
    const list = [
      { topicId: "a", at: "2026-10-12T00:00:00Z" },
      { topicId: "b", at: "2026-10-01T00:00:00Z" },
      { topicId: "a", at: "2026-10-10T00:00:00Z" },
    ];
    expect(recentSightingTopics(list, now)).toEqual(["a"]);
  });
});

describe("reroute", () => {
  it("sets the filter to the topic and opens the grammar tab", () => {
    const want = { stages: [], topics: [s2[0].id], routes: [routeOf(s2[0].id)!.route.id] };
    expect(topicFilter(s2[0].id)).toEqual(want);
    expect(topicFilter("nope")).toBeNull();
    const calls: unknown[] = [];
    const ok = routeToPractice({ setGrammarFilter: (f) => calls.push(f), openPractice: (t) => calls.push(t) }, s2[0].id);
    expect(ok).toBe(true);
    expect(calls).toEqual([want, "grammar"]);
    expect(routeToPractice({}, s2[0].id)).toBe(false);
  });
});

describe("mistake groups", () => {
  it("groups by error tag, biggest first, with each group's main topic; unshowable questions are left out", () => {
    const qs = [
      q({ id: "a", errorTag: "article", topicId: s1[0].id }),
      q({ id: "b", errorTag: "plural", topicId: s1[0].id }),
      q({ id: "c", errorTag: "article", topicId: s1[1].id }),
      q({ id: "d", errorTag: "article", topicId: s1[1].id }),
      q({ id: "e", errorTag: "voice", type: "blank" }),
    ];
    const groups = groupMistakes(qs);
    expect(groups.map((g) => [g.errorTag, g.questions.length, g.topicId])).toEqual([
      ["article", 3, s1[1].id],
      ["plural", 1, s1[0].id],
    ]);
    expect(groups[0].label).toBe("冠詞");
    expect(mistakeCount(groups)).toBe(4);
  });
});
