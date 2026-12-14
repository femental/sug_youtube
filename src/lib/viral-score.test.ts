import { describe, expect, it } from "vitest";
import type { TrendCandidate } from "@/types";
import { computeMetrics, rankByViralScore } from "./viral-score";

const NOW = new Date("2026-12-10T12:00:00Z");
const HOUR = 60 * 60 * 1000;

function hoursAgo(h: number): string {
  return new Date(NOW.getTime() - h * HOUR).toISOString();
}

function candidate(overrides: Partial<TrendCandidate> = {}): TrendCandidate {
  return {
    id: "v1",
    title: "title",
    description: "",
    tags: [],
    channelId: "c1",
    channelTitle: "channel",
    publishedAt: hoursAgo(10),
    thumbnailUrl: "https://i.ytimg.com/x.jpg",
    viewCount: 1000,
    likeCount: 50,
    commentCount: 10,
    durationSeconds: 600,
    channelSubscriberCount: 500,
    ...overrides,
  };
}

describe("computeMetrics", () => {
  it("computes viewsPerHour from elapsed hours", () => {
    const m = computeMetrics(candidate({ viewCount: 1000, publishedAt: hoursAgo(10) }), NOW);
    expect(m.viewsPerHour).toBeCloseTo(100);
  });

  it("treats less than 1 hour elapsed as 1 hour", () => {
    const m = computeMetrics(candidate({ viewCount: 600, publishedAt: hoursAgo(0.25) }), NOW);
    expect(m.viewsPerHour).toBe(600);
  });

  it("treats a future publishedAt as 1 hour", () => {
    const m = computeMetrics(candidate({ viewCount: 600, publishedAt: hoursAgo(-2) }), NOW);
    expect(m.viewsPerHour).toBe(600);
  });

  it("computes engagementRate as (likes + comments) / views", () => {
    const m = computeMetrics(candidate({ viewCount: 1000, likeCount: 50, commentCount: 10 }), NOW);
    expect(m.engagementRate).toBeCloseTo(0.06);
  });

  it("handles zero views without dividing by zero", () => {
    const m = computeMetrics(candidate({ viewCount: 0, likeCount: 3, commentCount: 2 }), NOW);
    expect(m.viewsPerHour).toBe(0);
    expect(m.engagementRate).toBe(5);
    expect(m.outlierRatio).toBe(0);
  });

  it("computes outlierRatio as views / subscribers", () => {
    const m = computeMetrics(candidate({ viewCount: 1000, channelSubscriberCount: 500 }), NOW);
    expect(m.outlierRatio).toBe(2);
  });

  it("returns null outlierRatio when subscriber count is null", () => {
    expect(computeMetrics(candidate({ channelSubscriberCount: null }), NOW).outlierRatio).toBeNull();
  });

  it("returns null outlierRatio when subscriber count is 0", () => {
    expect(computeMetrics(candidate({ channelSubscriberCount: 0 }), NOW).outlierRatio).toBeNull();
  });

  it("does not include viralScore", () => {
    expect(computeMetrics(candidate(), NOW)).not.toHaveProperty("viralScore");
  });
});

describe("rankByViralScore", () => {
  it("returns an empty array for no candidates", () => {
    expect(rankByViralScore([], NOW)).toEqual([]);
  });

  it("gives a single candidate with known subscribers a score of 100", () => {
    const [only] = rankByViralScore([candidate()], NOW);
    expect(only.metrics.viralScore).toBe(100);
  });

  it("uses 0.5 for the outlier term when subscribers are unknown", () => {
    const [only] = rankByViralScore([candidate({ channelSubscriberCount: null })], NOW);
    // 0.5*1 + 0.3*0.5 + 0.2*1 = 0.85
    expect(only.metrics.viralScore).toBe(85);
    expect(only.metrics.outlierRatio).toBeNull();
  });

  it("uses 0.5 for the outlier term when subscribers are 0", () => {
    const [only] = rankByViralScore([candidate({ channelSubscriberCount: 0 })], NOW);
    expect(only.metrics.viralScore).toBe(85);
  });

  it("gives every candidate 100 when all metrics are equal", () => {
    const ranked = rankByViralScore([candidate({ id: "a" }), candidate({ id: "b" })], NOW);
    expect(ranked.map((v) => v.metrics.viralScore)).toEqual([100, 100]);
  });

  it("produces integer scores within 0..100", () => {
    const ranked = rankByViralScore(
      [
        candidate({ id: "a", viewCount: 10, likeCount: 0, commentCount: 0, channelSubscriberCount: 1_000_000 }),
        candidate({ id: "b", viewCount: 500_000, likeCount: 20_000, commentCount: 900, channelSubscriberCount: 3_000 }),
        candidate({ id: "c", viewCount: 30_000, likeCount: 800, commentCount: 40, channelSubscriberCount: null }),
        candidate({ id: "d", viewCount: 0, likeCount: 0, commentCount: 0, channelSubscriberCount: 10 }),
      ],
      NOW,
    );
    for (const v of ranked) {
      expect(Number.isInteger(v.metrics.viralScore)).toBe(true);
      expect(v.metrics.viralScore).toBeGreaterThanOrEqual(0);
      expect(v.metrics.viralScore).toBeLessThanOrEqual(100);
    }
  });

  it("gives the best candidate on every metric 100 and the worst 0", () => {
    const ranked = rankByViralScore(
      [
        candidate({ id: "low", viewCount: 100, likeCount: 1, commentCount: 0, channelSubscriberCount: 10_000 }),
        candidate({ id: "high", viewCount: 100_000, likeCount: 10_000, commentCount: 1_000, channelSubscriberCount: 1_000 }),
      ],
      NOW,
    );
    expect(ranked.map((v) => v.id)).toEqual(["high", "low"]);
    expect(ranked[0].metrics.viralScore).toBe(100);
    expect(ranked[1].metrics.viralScore).toBe(0);
  });

  it("sorts by viralScore descending", () => {
    const ranked = rankByViralScore(
      [
        candidate({ id: "slow", viewCount: 100, publishedAt: hoursAgo(100) }),
        candidate({ id: "fast", viewCount: 100_000, publishedAt: hoursAgo(2) }),
        candidate({ id: "mid", viewCount: 5_000, publishedAt: hoursAgo(20) }),
      ],
      NOW,
    );
    expect(ranked.map((v) => v.id)).toEqual(["fast", "mid", "slow"]);
    const scores = ranked.map((v) => v.metrics.viralScore);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("breaks ties by viewCount descending", () => {
    // 두 후보의 세 점수 항목이 모두 같다 (vph 100, 참여율 0.1, 보정한 outlier 100/(100+1만) = 200/(10,200+1만))
    const small = candidate({ id: "small", viewCount: 100, likeCount: 10, commentCount: 0, publishedAt: hoursAgo(1), channelSubscriberCount: 100 });
    const big = candidate({ id: "big", viewCount: 200, likeCount: 20, commentCount: 0, publishedAt: hoursAgo(2), channelSubscriberCount: 10_200 });
    const ranked = rankByViralScore([small, big], NOW);
    expect(ranked[0].metrics.viralScore).toBe(ranked[1].metrics.viralScore);
    expect(ranked.map((v) => v.id)).toEqual(["big", "small"]);
  });

  it("does not let a tiny channel's few views outrank a real hit via the subscriber ratio", () => {
    // 시간당 조회수·참여율은 같다. 원시 구독자 대비 조회수는 tiny 500배, hit 100배.
    const tiny = candidate({ id: "tiny", viewCount: 1_000, likeCount: 20, commentCount: 0, publishedAt: hoursAgo(1), channelSubscriberCount: 2 });
    const hit = candidate({ id: "hit", viewCount: 100_000, likeCount: 2_000, commentCount: 0, publishedAt: hoursAgo(100), channelSubscriberCount: 1_000 });
    const ranked = rankByViralScore([tiny, hit], NOW);
    expect(ranked.map((v) => v.id)).toEqual(["hit", "tiny"]);
    // 보정은 점수에만 쓰고, 응답의 지표는 원시값 그대로 둔다.
    expect(ranked.find((v) => v.id === "tiny")?.metrics.outlierRatio).toBe(500);
  });

  it("does not let a high engagement rate from few views outrank a large sample", () => {
    // 시간당 조회수·구독자 대비 조회수는 같다 (구독자 미상). 원시 참여율은 few 0.3, many 0.12, low 0.01.
    const few = candidate({ id: "few", viewCount: 100, likeCount: 30, commentCount: 0, publishedAt: hoursAgo(1), channelSubscriberCount: null });
    const many = candidate({ id: "many", viewCount: 100_000, likeCount: 12_000, commentCount: 0, publishedAt: hoursAgo(1_000), channelSubscriberCount: null });
    const low = candidate({ id: "low", viewCount: 100_000, likeCount: 1_000, commentCount: 0, publishedAt: hoursAgo(1_000), channelSubscriberCount: null });
    const ranked = rankByViralScore([few, many, low, { ...low, id: "low2" }], NOW);
    expect(ranked.slice(0, 2).map((v) => v.id)).toEqual(["many", "few"]);
    expect(ranked.find((v) => v.id === "few")?.metrics.engagementRate).toBeCloseTo(0.3);
  });

  it("limits to 10 results by default", () => {
    const many = Array.from({ length: 15 }, (_, i) => candidate({ id: `v${i}`, viewCount: 1000 + i * 100 }));
    expect(rankByViralScore(many, NOW)).toHaveLength(10);
  });

  it("respects a custom limit", () => {
    const many = Array.from({ length: 15 }, (_, i) => candidate({ id: `v${i}`, viewCount: 1000 + i * 100 }));
    const ranked = rankByViralScore(many, NOW, 3);
    expect(ranked.map((v) => v.id)).toEqual(["v14", "v13", "v12"]);
  });

  it("sets reason to null and keeps candidate fields", () => {
    const c = candidate({ id: "keep", title: "제목" });
    const [v] = rankByViralScore([c], NOW);
    expect(v.reason).toBeNull();
    expect(v.id).toBe("keep");
    expect(v.title).toBe("제목");
    expect(v.channelSubscriberCount).toBe(500);
    expect(v.metrics.viewsPerHour).toBeCloseTo(100);
  });

  it("does not mutate the input array or its items", () => {
    const input = [
      candidate({ id: "a", viewCount: 10 }),
      candidate({ id: "b", viewCount: 10_000 }),
      candidate({ id: "c", viewCount: 500 }),
    ];
    const snapshot = structuredClone(input);
    rankByViralScore(input, NOW, 2);
    expect(input).toEqual(snapshot);
  });

  it("works on frozen input", () => {
    const input = Object.freeze([Object.freeze(candidate({ id: "a" })), Object.freeze(candidate({ id: "b", viewCount: 5 }))]);
    expect(() => rankByViralScore(input as TrendCandidate[], NOW)).not.toThrow();
  });
});
