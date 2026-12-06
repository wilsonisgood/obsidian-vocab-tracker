import { describe, expect, it } from "vitest";
import { GRAMMAR_TOPICS, topicById } from "../../../src/core/grammar/catalog";
import {
  difficultyDots,
  mainRouteCounts,
  ROUTES,
  routeOf,
  routePath,
  routeTopicIds,
  stageMark,
  stageTopics,
} from "../../../src/core/grammar/routes";

describe("ROUTES", () => {
  it("has 11 routes and 33 stages", () => {
    expect(ROUTES).toHaveLength(11);
    expect(ROUTES.reduce((n, r) => n + r.stages.length, 0)).toBe(33);
    expect(new Set(ROUTES.map((r) => r.id)).size).toBe(11);
  });

  it("gives every one of the 85 topics exactly one main route", () => {
    expect(GRAMMAR_TOPICS).toHaveLength(85);
    for (const [id, n] of mainRouteCounts()) expect(n, id).toBe(1);
    for (const t of GRAMMAR_TOPICS) expect(routeOf(t.id), t.id).toBeDefined();
  });

  it("only names existing topics, and shared nodes live on another route", () => {
    for (const r of ROUTES) {
      for (const s of r.stages) {
        for (const id of [...s.topicIds, ...(s.shared ?? [])]) expect(topicById(id), `${s.id} ${id}`).toBeDefined();
        for (const id of s.shared ?? []) expect(routeOf(id)!.route.id).not.toBe(r.id);
      }
    }
    const shared = ROUTES.flatMap((r) => r.stages.flatMap((s) => s.shared ?? []));
    expect(shared.sort()).toEqual(
      ["basic-conjunctions", "ellipsis-substitution", "frequency-adverbs", "participle-adjectives", "prepositions-time-place", "reported-speech"].sort()
    );
  });

  it("gives every stage its copy and at least one English example", () => {
    for (const r of ROUTES) {
      expect(r.title && r.canDo).toBeTruthy();
      r.stages.forEach((s, i) => {
        expect(s.id).toBe(`${r.id}/${i + 1}`);
        expect(s.title && s.canDo).toBeTruthy();
        expect(s.examples.length).toBeGreaterThanOrEqual(1);
        for (const ex of s.examples) expect(ex).toMatch(/^[A-Z][^一-鿿]+[.?!]$/);
      });
    }
  });

  it("counts the link route as 3 main + 2 shared", () => {
    const link = ROUTES.find((r) => r.id === "link")!;
    expect(routeTopicIds(link)).toHaveLength(5);
  });

  it("helpers", () => {
    expect(routePath("present-perfect-intro")).toBe("說過去、現在、未來 › 從過去到現在");
    expect(stageMark(2)).toBe("③");
    expect(difficultyDots(3)).toBe("●○○");
    expect(difficultyDots(4)).toBe("●●○");
    expect(difficultyDots(9)).toBe("●●●");
    const s = ROUTES[1].stages[0];
    expect(stageTopics(s).map((t) => t.id)).toEqual([...s.topicIds, ...(s.shared ?? [])]);
  });
});
