import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChannelNotFoundError,
  LlmResponseError,
  MissingApiKeyError,
  QuotaExceededError,
  UpstreamError,
} from "@/lib/errors";
import type {
  AnalysisResult,
  ApiErrorBody,
  ChannelInfo,
  ChannelProfile,
  ContentIdea,
  TrendCandidate,
  VideoStats,
} from "@/types";
import { rankByViralScore } from "@/lib/viral-score";
import { runAnalysis, type AnalyzeDeps } from "./handler";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;

const channel: ChannelInfo = {
  id: "UCmychannel0000000000000",
  title: "내 채널",
  handle: "my_channel",
  subscriberCount: 1000,
  uploadsPlaylistId: "UUmychannel0000000000000",
  thumbnailUrl: "https://example.com/me.jpg",
};

const myVideos: VideoStats[] = [
  {
    id: "mine1",
    title: "내 영상",
    description: "",
    tags: [],
    channelId: channel.id,
    channelTitle: channel.title,
    publishedAt: "2026-12-01T00:00:00.000Z",
    thumbnailUrl: "https://example.com/mine1.jpg",
    viewCount: 100,
    likeCount: 10,
    commentCount: 1,
    durationSeconds: 600,
  },
];

const profile: ChannelProfile = {
  summary: "요리 채널",
  topics: ["요리"],
  format: "10분 레시피",
  audience: "자취생",
  keywords: ["자취 요리", "간단 레시피", "원팬 요리"],
};

/** 조회수가 클수록 점수가 높아지도록 만든 후보 12개 (구독자·게시 시각·참여율 동일). */
function makeCandidates(count: number, { prefix = "v", durationSeconds = 600 } = {}): TrendCandidate[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`,
    title: `영상 ${i}`,
    description: "",
    tags: [],
    channelId: `UCother${i}`,
    channelTitle: `채널 ${i}`,
    publishedAt: new Date(NOW.getTime() - 24 * HOUR_MS).toISOString(),
    thumbnailUrl: `https://example.com/v${i}.jpg`,
    viewCount: (i + 1) * 1000,
    likeCount: (i + 1) * 50,
    commentCount: (i + 1) * 5,
    durationSeconds,
    channelSubscriberCount: 10_000,
  }));
}

const ideas: ContentIdea[] = [
  { title: "아이디어 1", description: "설명 1", format: "long", referenceVideoIds: ["v11"] },
  { title: "아이디어 2", description: "설명 2", format: "long", referenceVideoIds: [] },
  { title: "아이디어 3", description: "설명 3", format: "long", referenceVideoIds: ["v10"] },
];

function makeDeps<O extends Partial<AnalyzeDeps> = Record<never, never>>(overrides: O = {} as O) {
  return {
    resolveChannel: vi.fn<AnalyzeDeps["resolveChannel"]>().mockResolvedValue(channel),
    getRecentVideos: vi.fn<AnalyzeDeps["getRecentVideos"]>().mockResolvedValue(myVideos),
    profileChannel: vi.fn<AnalyzeDeps["profileChannel"]>().mockResolvedValue(profile),
    searchTrending: vi.fn<AnalyzeDeps["searchTrending"]>().mockResolvedValue(makeCandidates(12)),
    analyzeTrends: vi.fn<AnalyzeDeps["analyzeTrends"]>().mockResolvedValue({
      reasons: [
        { videoId: "v11", reason: "가장 많이 본 영상" },
        { videoId: "v5", reason: "중간 영상" },
      ],
      ideas,
    }),
    now: vi.fn(() => new Date(NOW)),
    ...overrides,
  } satisfies AnalyzeDeps;
}

describe("runAnalysis — 정상 흐름", () => {
  it("각 단계에 올바른 인자를 넘기고 200 AnalysisResult를 반환한다", async () => {
    const deps = makeDeps();
    const res = await runAnalysis({ channel: "@my_channel" }, deps);

    expect(res.status).toBe(200);
    expect(deps.resolveChannel).toHaveBeenCalledWith({ kind: "handle", value: "my_channel" });
    expect(deps.getRecentVideos).toHaveBeenCalledWith(channel.uploadsPlaylistId, 30);
    expect(deps.profileChannel).toHaveBeenCalledWith(channel, myVideos);
    expect(deps.searchTrending).toHaveBeenCalledWith(profile.keywords, {
      excludeChannelId: channel.id,
      now: NOW,
    });

    const body = res.body as AnalysisResult;
    expect(body.channel).toEqual(channel);
    expect(body.profile).toEqual(profile);
    expect(body.ideas).toEqual(ideas);
    expect(body.generatedAt).toBe(NOW.toISOString());
  });

  it("URL·UC ID 입력도 파싱해서 resolveChannel에 넘긴다", async () => {
    const deps = makeDeps();
    await runAnalysis({ channel: "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv" }, deps);
    expect(deps.resolveChannel).toHaveBeenCalledWith({
      kind: "id",
      value: "UCabcdefghijklmnopqrstuv",
    });
  });

  it("trending.long은 viralScore 내림차순 최대 10개이고 analyzeTrends에도 그 10개를 넘긴다", async () => {
    const deps = makeDeps();
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    const body = res.body as AnalysisResult;

    expect(body.trending.long).toHaveLength(10);
    const scores = body.trending.long.map((v) => v.metrics.viralScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // 조회수가 가장 적은 두 개(v0, v1)는 잘린다.
    expect(body.trending.long.map((v) => v.id)).not.toContain("v0");
    expect(body.trending.long.map((v) => v.id)).not.toContain("v1");

    expect(deps.analyzeTrends).toHaveBeenCalledTimes(1);
    const [passedProfile, passedTop] = deps.analyzeTrends.mock.calls[0];
    expect(passedProfile).toEqual(profile);
    expect(passedTop.map((v) => v.id)).toEqual(body.trending.long.map((v) => v.id));
  });

  it("롱만 있으면 trending.short는 빈 배열", async () => {
    const res = await runAnalysis({ channel: "@my_channel" }, makeDeps());
    expect((res.body as AnalysisResult).trending.short).toEqual([]);
  });

  it("후보를 숏(180초 이하)·롱으로 나눠 그룹마다 최대 10개를 돌려준다", async () => {
    const deps = makeDeps({
      searchTrending: vi
        .fn<AnalyzeDeps["searchTrending"]>()
        .mockResolvedValue([
          ...makeCandidates(12, { prefix: "L", durationSeconds: 600 }),
          ...makeCandidates(12, { prefix: "S", durationSeconds: 45 }),
        ]),
    });
    const body = (await runAnalysis({ channel: "@my_channel" }, deps)).body as AnalysisResult;

    expect(body.trending.long).toHaveLength(10);
    expect(body.trending.short).toHaveLength(10);
    expect(body.trending.long.every((v) => v.id.startsWith("L"))).toBe(true);
    expect(body.trending.short.every((v) => v.id.startsWith("S"))).toBe(true);
  });

  it("점수는 그룹 안에서 매긴다: 숏이 섞여도 롱의 점수는 롱만으로 매긴 것과 같다", async () => {
    const longs = makeCandidates(12, { prefix: "L", durationSeconds: 600 });
    // 숏은 시간당 조회수가 훨씬 높아 섞어서 매기면 롱 점수가 바닥으로 눌린다.
    const shorts = makeCandidates(5, { prefix: "S", durationSeconds: 30 }).map((c) => ({
      ...c,
      viewCount: c.viewCount * 1000,
    }));
    const deps = makeDeps({
      searchTrending: vi.fn<AnalyzeDeps["searchTrending"]>().mockResolvedValue([...shorts, ...longs]),
    });
    const body = (await runAnalysis({ channel: "@my_channel" }, deps)).body as AnalysisResult;

    expect(body.trending.long.map((v) => [v.id, v.metrics.viralScore])).toEqual(
      rankByViralScore(longs, NOW, 10).map((v) => [v.id, v.metrics.viralScore]),
    );
  });

  it("analyzeTrends는 롱·숏을 합친 목록을 받고, reason은 두 목록 모두에 채운다", async () => {
    const deps = makeDeps({
      searchTrending: vi
        .fn<AnalyzeDeps["searchTrending"]>()
        .mockResolvedValue([
          ...makeCandidates(12, { prefix: "L", durationSeconds: 600 }),
          ...makeCandidates(12, { prefix: "S", durationSeconds: 45 }),
        ]),
      analyzeTrends: vi.fn<AnalyzeDeps["analyzeTrends"]>().mockResolvedValue({
        reasons: [
          { videoId: "L11", reason: "롱 이유" },
          { videoId: "S11", reason: "숏 이유" },
        ],
        ideas,
      }),
    });
    const body = (await runAnalysis({ channel: "@my_channel" }, deps)).body as AnalysisResult;

    const passed = deps.analyzeTrends.mock.calls[0][1];
    expect(passed.map((v) => v.id)).toEqual(
      [...body.trending.long, ...body.trending.short].map((v) => v.id),
    );
    expect(passed).toHaveLength(20);
    expect(body.trending.long.find((v) => v.id === "L11")?.reason).toBe("롱 이유");
    expect(body.trending.short.find((v) => v.id === "S11")?.reason).toBe("숏 이유");
  });

  it("reasons를 videoId로 매칭해 reason을 채우고 없으면 null", async () => {
    const deps = makeDeps();
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    const byId = new Map((res.body as AnalysisResult).trending.long.map((v) => [v.id, v]));

    expect(byId.get("v11")?.reason).toBe("가장 많이 본 영상");
    expect(byId.get("v5")?.reason).toBe("중간 영상");
    expect(byId.get("v8")?.reason).toBeNull();
  });

  it("now는 요청당 한 번만 구한다", async () => {
    const deps = makeDeps();
    await runAnalysis({ channel: "@my_channel" }, deps);
    expect(deps.now).toHaveBeenCalledTimes(1);
  });

  it("내 채널 최근 영상이 0개여도 진행한다", async () => {
    const deps = makeDeps({
      getRecentVideos: vi.fn<AnalyzeDeps["getRecentVideos"]>().mockResolvedValue([]),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res.status).toBe(200);
    expect(deps.profileChannel).toHaveBeenCalledWith(channel, []);
  });

  it("트렌드 0개면 200, trending: { long: [], short: [] }, ideas: []", async () => {
    const deps = makeDeps({
      searchTrending: vi.fn<AnalyzeDeps["searchTrending"]>().mockResolvedValue([]),
      analyzeTrends: vi
        .fn<AnalyzeDeps["analyzeTrends"]>()
        .mockResolvedValue({ reasons: [], ideas: [] }),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);

    expect(res.status).toBe(200);
    const body = res.body as AnalysisResult;
    expect(body.trending).toEqual({ long: [], short: [] });
    expect(body.ideas).toEqual([]);
  });
});

describe("runAnalysis — 잘못된 입력", () => {
  it.each([
    ["null", null],
    ["빈 객체", {}],
    ["channel이 숫자", { channel: 1 }],
    ["지원하지 않는 형식", { channel: "https://example.com/foo" }],
    ["빈 문자열", { channel: "   " }],
  ])("%s → 400 INVALID_INPUT, services 미호출", async (_label, body) => {
    const deps = makeDeps();
    const res = await runAnalysis(body, deps);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: "INVALID_INPUT",
        message: "채널 주소, @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.",
      },
    });
    expect(deps.resolveChannel).not.toHaveBeenCalled();
    expect(deps.getRecentVideos).not.toHaveBeenCalled();
    expect(deps.profileChannel).not.toHaveBeenCalled();
    expect(deps.searchTrending).not.toHaveBeenCalled();
    expect(deps.analyzeTrends).not.toHaveBeenCalled();
  });
});

describe("runAnalysis — 에러 매핑", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("ChannelNotFoundError → 404", async () => {
    const deps = makeDeps({
      resolveChannel: vi
        .fn<AnalyzeDeps["resolveChannel"]>()
        .mockRejectedValue(new ChannelNotFoundError()),
    });
    const res = await runAnalysis({ channel: "@nobody" }, deps);
    expect(res).toEqual({
      status: 404,
      body: {
        error: {
          code: "CHANNEL_NOT_FOUND",
          message: "채널을 찾을 수 없어요. 주소를 다시 확인해 주세요.",
        },
      },
    });
    expect(deps.getRecentVideos).not.toHaveBeenCalled();
  });

  it("QuotaExceededError → 429", async () => {
    const deps = makeDeps({
      searchTrending: vi
        .fn<AnalyzeDeps["searchTrending"]>()
        .mockRejectedValue(new QuotaExceededError()),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res).toEqual({
      status: 429,
      body: {
        error: {
          code: "QUOTA_EXCEEDED",
          message: "오늘 YouTube API 사용량을 다 썼어요. 내일 다시 시도해 주세요.",
        },
      },
    });
  });

  it("MissingApiKeyError → 500 MISSING_API_KEY (env 이름 노출 없음)", async () => {
    const deps = makeDeps({
      resolveChannel: vi
        .fn<AnalyzeDeps["resolveChannel"]>()
        .mockRejectedValue(new MissingApiKeyError("YOUTUBE_API_KEY")),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res).toEqual({
      status: 500,
      body: {
        error: {
          code: "MISSING_API_KEY",
          message: "서버에 API 키가 설정되지 않았어요. `.env.local`을 확인해 주세요.",
        },
      },
    });
  });

  it("LlmResponseError → 502", async () => {
    const deps = makeDeps({
      profileChannel: vi
        .fn<AnalyzeDeps["profileChannel"]>()
        .mockRejectedValue(new LlmResponseError()),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res).toEqual({
      status: 502,
      body: {
        error: {
          code: "LLM_FAILED",
          message: "분석 결과를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
        },
      },
    });
    expect(deps.searchTrending).not.toHaveBeenCalled();
  });

  it("UpstreamError → 502 UPSTREAM_ERROR", async () => {
    const deps = makeDeps({
      getRecentVideos: vi
        .fn<AnalyzeDeps["getRecentVideos"]>()
        .mockRejectedValue(new UpstreamError()),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res.status).toBe(502);
    expect((res.body as ApiErrorBody).error.code).toBe("UPSTREAM_ERROR");
  });

  it("일반 Error → 500 INTERNAL_ERROR, 원래 메시지·스택 미포함, 서버 로그에만 기록", async () => {
    const boom = new Error("secret internal detail at /srv/app.ts:42");
    const deps = makeDeps({
      analyzeTrends: vi.fn<AnalyzeDeps["analyzeTrends"]>().mockRejectedValue(boom),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);

    expect(res).toEqual({
      status: 500,
      body: {
        error: {
          code: "INTERNAL_ERROR",
          message: "알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.",
        },
      },
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("secret internal detail");
    expect(serialized).not.toContain(boom.stack ?? "__no_stack__");
    expect(errorSpy).toHaveBeenCalled();
    expect(errorSpy.mock.calls.flat()).toContain(boom);
  });

  it("Error가 아닌 값이 throw돼도 500 INTERNAL_ERROR", async () => {
    const deps = makeDeps({
      resolveChannel: vi.fn<AnalyzeDeps["resolveChannel"]>().mockRejectedValue("string thrown"),
    });
    const res = await runAnalysis({ channel: "@my_channel" }, deps);
    expect(res.status).toBe(500);
    expect((res.body as ApiErrorBody).error.code).toBe("INTERNAL_ERROR");
  });
});
