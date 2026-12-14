import type { TrendCandidate, TrendingVideo, ViralMetrics } from "@/types";

const HOUR_MS = 60 * 60 * 1000;
const WEIGHTS = { viewsPerHour: 0.5, outlierRatio: 0.3, engagementRate: 0.2 } as const;
/** 구독자 수를 모를 때 outlierRatio 항목에 쓰는 중립값 */
const NEUTRAL = 0.5;
/**
 * 점수용 보정값. 작은 숫자로 나눈 비율은 운에 크게 흔들리므로
 * 구독자 대비 조회수는 분모에 구독자 SUBSCRIBER_PRIOR명을 더하고,
 * 참여율은 후보 중앙값 쪽으로 조회수 ENGAGEMENT_PRIOR_VIEWS회 분량만큼 당긴다.
 */
const SUBSCRIBER_PRIOR = 10_000;
const ENGAGEMENT_PRIOR_VIEWS = 5_000;

type RawMetrics = Omit<ViralMetrics, "viralScore">;

/** 후보 하나의 원시 지표. 현재 시각은 인자로만 받는다. */
export function computeMetrics(c: TrendCandidate, now: Date): RawMetrics {
  const elapsedHours = (now.getTime() - Date.parse(c.publishedAt)) / HOUR_MS;
  const subs = c.channelSubscriberCount;
  return {
    viewsPerHour: c.viewCount / Math.max(elapsedHours, 1),
    engagementRate: (c.likeCount + c.commentCount) / Math.max(c.viewCount, 1),
    outlierRatio: subs === null || subs <= 0 ? null : c.viewCount / subs,
  };
}

/** 값 목록을 0~1로 min-max 정규화하는 함수를 만든다. 값이 하나뿐이거나 모두 같으면 1. */
function normalizer(values: number[]): (v: number) => number {
  if (values.length === 0) return () => 1;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  return range === 0 ? () => 1 : (v) => (v - min) / range;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** 분포가 한쪽으로 크게 치우치는 지표(시간당 조회수, 구독자 대비 조회수)는 log 스케일로 본다. */
const logScale = (v: number) => Math.log1p(Math.max(v, 0));

/**
 * 후보 집합 안에서 바이럴 점수(0~100 정수)를 매기고 내림차순으로 상위 limit개를 반환한다.
 * 점수에는 보정한 비율을 쓰고, 반환하는 metrics에는 원시값을 담는다.
 * 동점이면 조회수 내림차순. 입력 배열과 원소는 변경하지 않는다.
 */
export function rankByViralScore(
  candidates: TrendCandidate[],
  now: Date,
  limit = 10,
): TrendingVideo[] {
  const raw = candidates.map((c) => computeMetrics(c, now));

  const vphLog = raw.map((m) => logScale(m.viewsPerHour));
  const outlierLog = candidates.map((c, i) =>
    raw[i].outlierRatio === null
      ? null
      : logScale(c.viewCount / ((c.channelSubscriberCount ?? 0) + SUBSCRIBER_PRIOR)),
  );
  const engagementPrior = median(raw.map((m) => m.engagementRate));
  const engagement = candidates.map(
    (c) =>
      (c.likeCount + c.commentCount + engagementPrior * ENGAGEMENT_PRIOR_VIEWS) /
      (c.viewCount + ENGAGEMENT_PRIOR_VIEWS),
  );
  const normVph = normalizer(vphLog);
  const normOutlier = normalizer(outlierLog.filter((v): v is number => v !== null));
  const normEngagement = normalizer(engagement);

  const scored: TrendingVideo[] = candidates.map((c, i) => {
    const o = outlierLog[i];
    const weighted =
      WEIGHTS.viewsPerHour * normVph(vphLog[i]) +
      WEIGHTS.outlierRatio * (o === null ? NEUTRAL : normOutlier(o)) +
      WEIGHTS.engagementRate * normEngagement(engagement[i]);
    return {
      ...c,
      metrics: { ...raw[i], viralScore: Math.round(weighted * 100) },
      reason: null,
    };
  });

  return scored
    .sort((a, b) => b.metrics.viralScore - a.metrics.viralScore || b.viewCount - a.viewCount)
    .slice(0, limit);
}
