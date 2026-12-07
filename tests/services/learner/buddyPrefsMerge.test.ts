import { describe, expect, it } from "vitest";
import { emptyLearnerShard, learnerFingerprint, mergeBuddyPrefs, mergeLearner, normalizeLearnerShard } from "../../../src/services/learner/learnerMerge";
import type { BuddyPrefs } from "../../../src/core/model/learner";

const vote = (kind: "joke" | "poem", at: string, verdict: "like" | "less" = "like") => ({ kind, verdict, at });

describe("buddyPrefs merge", () => {
  it("takes the newer surpriseAt and unions votes without repeats", () => {
    const a: BuddyPrefs = { surpriseAt: "2026-12-01T00:00:00.000Z", votes: [vote("joke", "2026-12-01T00:00:00.000Z")] };
    const b: BuddyPrefs = { surpriseAt: "2026-12-05T00:00:00.000Z", votes: [vote("joke", "2026-12-01T00:00:00.000Z"), vote("poem", "2026-12-04T00:00:00.000Z", "less")] };
    const m = mergeBuddyPrefs(a, b)!;
    expect(m.surpriseAt).toBe("2026-12-05T00:00:00.000Z");
    expect(m.votes.map((v) => v.kind)).toEqual(["joke", "poem"]);
  });
  it("keeps the newest 50 votes", () => {
    const votes = Array.from({ length: 60 }, (_, i) => vote("joke", new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
    const m = mergeBuddyPrefs({ votes: votes.slice(0, 30) }, { votes: votes.slice(30) })!;
    expect(m.votes).toHaveLength(50);
    expect(m.votes[49].at).toBe(votes[59].at);
    expect(m.votes[0].at).toBe(votes[10].at);
  });
  it("one-sided and empty", () => {
    expect(mergeBuddyPrefs(undefined, undefined)).toBeUndefined();
    expect(mergeBuddyPrefs({ votes: [] }, undefined)).toEqual({ votes: [] });
  });
  it("goes through the shard merge, normalize and fingerprint", () => {
    const local = { ...emptyLearnerShard(), buddyPrefs: { votes: [vote("joke", "2026-12-01T00:00:00.000Z")] } };
    const remote = normalizeLearnerShard({ ...emptyLearnerShard(), buddyPrefs: { surpriseAt: "2026-12-02T00:00:00.000Z", votes: [vote("poem", "2026-12-02T00:00:00.000Z"), { kind: "bad", verdict: "like", at: "x" }] } });
    expect(remote.buddyPrefs!.votes).toHaveLength(1);
    const merged = mergeLearner(local, remote);
    expect(merged.buddyPrefs!.votes).toHaveLength(2);
    expect(learnerFingerprint(merged)).not.toBe(learnerFingerprint(local));
  });
});
