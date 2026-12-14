import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ChannelNotFoundError,
  MissingApiKeyError,
  QuotaExceededError,
  UpstreamError,
} from "@/lib/errors";
import { getRecentVideos, resolveChannel, searchTrending } from "./youtube";

const KEY = "test-key";
const NOW = new Date("2026-12-10T12:00:00.000Z");
const CHANNEL_ID = "UCabcdefghijklmnopqrstuv";

type Route = (url: URL) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** 경로(channels, videos, search, playlistItems)별 응답을 돌려주는 가짜 fetch. 호출된 URL을 기록한다. */
function fakeFetch(routes: Record<string, Route>) {
  const calls: URL[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const resource = url.pathname.split("/").pop() ?? "";
    const route = routes[resource];
    if (!route) throw new Error(`unexpected request: ${resource}`);
    return route(url);
  });
  return { fetchFn: fn as unknown as typeof fetch, calls };
}

function callsTo(calls: URL[], resource: string): URL[] {
  return calls.filter((u) => u.pathname.endsWith(`/${resource}`));
}

function channelItem(overrides: Record<string, unknown> = {}) {
  return {
    id: CHANNEL_ID,
    snippet: {
      title: "내 채널",
      customUrl: "@mychannel",
      thumbnails: {
        default: { url: "https://yt3/default.jpg" },
        medium: { url: "https://yt3/medium.jpg" },
      },
    },
    statistics: { subscriberCount: "12345", hiddenSubscriberCount: false },
    contentDetails: { relatedPlaylists: { uploads: "UUabcdefghijklmnopqrstuv" } },
    ...overrides,
  };
}

function videoItem(id: string, opts: { channelId?: string; publishedAt?: string; duration?: string } = {}) {
  return {
    id,
    snippet: {
      title: `title ${id}`,
      description: `desc ${id}`,
      tags: ["a", "b"],
      channelId: opts.channelId ?? "UCother",
      channelTitle: "다른 채널",
      publishedAt: opts.publishedAt ?? "2026-12-09T00:00:00Z",
      thumbnails: {
        default: { url: `https://i.ytimg.com/${id}/default.jpg` },
        high: { url: `https://i.ytimg.com/${id}/high.jpg` },
      },
    },
    statistics: { viewCount: "1000", likeCount: "50", commentCount: "7" },
    ...(opts.duration === undefined ? {} : { contentDetails: { duration: opts.duration } }),
  };
}

function searchItem(videoId: string, channelId = "UCother") {
  return { id: { kind: "youtube#video", videoId }, snippet: { channelId } };
}

/** videos.list 요청의 id 파라미터에 맞춰 영상을 돌려준다. */
function videosRoute(channelOf: (id: string) => string = () => "UCother"): Route {
  return (url) => {
    const ids = (url.searchParams.get("id") ?? "").split(",").filter(Boolean);
    return json({ items: ids.map((id) => videoItem(id, { channelId: channelOf(id) })) });
  };
}

/** channels.list?part=statistics 요청의 id 파라미터에 맞춰 구독자 수를 돌려준다. */
function channelStatsRoute(subs: (id: string) => Record<string, unknown> = () => ({ subscriberCount: "500" })): Route {
  return (url) => {
    const ids = (url.searchParams.get("id") ?? "").split(",").filter(Boolean);
    return json({ items: ids.map((id) => ({ id, statistics: subs(id) })) });
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveChannel", () => {
  it("handle 입력은 forHandle=@<handle> 로 channels.list를 호출한다", async () => {
    const { fetchFn, calls } = fakeFetch({ channels: () => json({ items: [channelItem()] }) });

    await resolveChannel({ kind: "handle", value: "mychannel" }, { apiKey: KEY, fetchFn });

    expect(calls).toHaveLength(1);
    const url = calls[0];
    expect(url.origin + url.pathname).toBe("https://www.googleapis.com/youtube/v3/channels");
    expect(url.searchParams.get("part")).toBe("snippet,statistics,contentDetails");
    expect(url.searchParams.get("forHandle")).toBe("@mychannel");
    expect(url.searchParams.has("id")).toBe(false);
    expect(url.searchParams.get("key")).toBe(KEY);
  });

  it("id 입력은 id=<UC…> 로 channels.list를 호출한다", async () => {
    const { fetchFn, calls } = fakeFetch({ channels: () => json({ items: [channelItem()] }) });

    await resolveChannel({ kind: "id", value: CHANNEL_ID }, { apiKey: KEY, fetchFn });

    expect(calls[0].searchParams.get("id")).toBe(CHANNEL_ID);
    expect(calls[0].searchParams.has("forHandle")).toBe(false);
  });

  it("한글 핸들도 인코딩되어 그대로 전달된다", async () => {
    const { fetchFn, calls } = fakeFetch({ channels: () => json({ items: [channelItem()] }) });

    await resolveChannel({ kind: "handle", value: "한글채널" }, { apiKey: KEY, fetchFn });

    expect(calls[0].searchParams.get("forHandle")).toBe("@한글채널");
  });

  it("응답을 ChannelInfo로 변환한다", async () => {
    const { fetchFn } = fakeFetch({ channels: () => json({ items: [channelItem()] }) });

    const info = await resolveChannel({ kind: "id", value: CHANNEL_ID }, { apiKey: KEY, fetchFn });

    expect(info).toEqual({
      id: CHANNEL_ID,
      title: "내 채널",
      handle: "mychannel",
      subscriberCount: 12345,
      uploadsPlaylistId: "UUabcdefghijklmnopqrstuv",
      thumbnailUrl: "https://yt3/medium.jpg",
    });
  });

  it("customUrl이 없으면 handle은 null", async () => {
    const item = channelItem();
    const { fetchFn } = fakeFetch({
      channels: () =>
        json({ items: [{ ...item, snippet: { ...item.snippet, customUrl: undefined } }] }),
    });

    const info = await resolveChannel({ kind: "id", value: CHANNEL_ID }, { apiKey: KEY, fetchFn });

    expect(info.handle).toBeNull();
  });

  it("구독자 수가 비공개면 subscriberCount는 null", async () => {
    const { fetchFn } = fakeFetch({
      channels: () =>
        json({ items: [channelItem({ statistics: { hiddenSubscriberCount: true } })] }),
    });

    const info = await resolveChannel({ kind: "id", value: CHANNEL_ID }, { apiKey: KEY, fetchFn });

    expect(info.subscriberCount).toBeNull();
  });

  it("items가 비어 있으면 ChannelNotFoundError", async () => {
    const { fetchFn } = fakeFetch({ channels: () => json({ items: [] }) });

    await expect(
      resolveChannel({ kind: "handle", value: "nobody" }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(ChannelNotFoundError);
  });

  it("items 필드가 없어도 ChannelNotFoundError", async () => {
    const { fetchFn } = fakeFetch({ channels: () => json({ pageInfo: { totalResults: 0 } }) });

    await expect(
      resolveChannel({ kind: "handle", value: "nobody" }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(ChannelNotFoundError);
  });
});

describe("API 키 처리", () => {
  it("키가 없으면 fetch 없이 MissingApiKeyError(YOUTUBE_API_KEY)", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "");
    const { fetchFn } = fakeFetch({});

    const promise = resolveChannel({ kind: "handle", value: "abc" }, { fetchFn });

    await expect(promise).rejects.toBeInstanceOf(MissingApiKeyError);
    await expect(promise).rejects.toMatchObject({ envName: "YOUTUBE_API_KEY" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("deps.apiKey가 빈 문자열이어도 MissingApiKeyError", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "env-key");
    const { fetchFn } = fakeFetch({});

    await expect(
      getRecentVideos("UUx", 30, { apiKey: "", fetchFn }),
    ).rejects.toBeInstanceOf(MissingApiKeyError);
  });

  it("deps.apiKey가 없으면 호출 시점의 process.env.YOUTUBE_API_KEY를 쓴다", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "env-key");
    const { fetchFn, calls } = fakeFetch({ channels: () => json({ items: [channelItem()] }) });

    await resolveChannel({ kind: "handle", value: "abc" }, { fetchFn });

    expect(calls[0].searchParams.get("key")).toBe("env-key");
  });

  it("searchTrending도 키가 없으면 MissingApiKeyError", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "");
    const { fetchFn } = fakeFetch({});

    await expect(
      searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, { fetchFn }),
    ).rejects.toBeInstanceOf(MissingApiKeyError);
  });
});

describe("에러 매핑", () => {
  it.each(["quotaExceeded", "dailyLimitExceeded"])("403 %s → QuotaExceededError", async (reason) => {
    const { fetchFn } = fakeFetch({
      channels: () =>
        json({ error: { code: 403, message: "quota", errors: [{ reason, domain: "youtube.quota" }] } }, 403),
    });

    await expect(
      resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(QuotaExceededError);
  });

  it("403 이지만 쿼터 사유가 아니면 UpstreamError", async () => {
    const { fetchFn } = fakeFetch({
      channels: () =>
        json({ error: { code: 403, message: "forbidden", errors: [{ reason: "forbidden" }] } }, 403),
    });

    await expect(
      resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });

  it("500 → UpstreamError (사용자 메시지는 기본 문구, 원인은 cause)", async () => {
    const { fetchFn } = fakeFetch({
      channels: () => json({ error: { code: 500, message: "backend boom" } }, 500),
    });

    const err = await resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).message).toBe(new UpstreamError().message);
    expect(String((err as Error).cause)).toContain("500");
  });

  it("네트워크 실패 → UpstreamError (cause에 원래 에러)", async () => {
    const boom = new TypeError("fetch failed");
    const fetchFn = vi.fn(async () => {
      throw boom;
    }) as unknown as typeof fetch;

    const err = await resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).cause).toBe(boom);
  });

  it("2xx인데 JSON이 아니면 UpstreamError", async () => {
    const { fetchFn } = fakeFetch({ channels: () => new Response("<html>", { status: 200 }) });

    await expect(
      resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });

  it("에러 cause에 API 키가 담기지 않는다", async () => {
    const { fetchFn } = fakeFetch({
      channels: () => json({ error: { code: 500, message: "backend boom" } }, 500),
    });

    const err = (await resolveChannel({ kind: "handle", value: "abc" }, { apiKey: KEY, fetchFn }).catch(
      (e: unknown) => e,
    )) as Error;

    expect(String(err.cause)).not.toContain(KEY);
    expect(err.message).not.toContain(KEY);
  });
});

describe("getRecentVideos", () => {
  const PLAYLIST = "UUabcdefghijklmnopqrstuv";

  function playlistRoute(ids: string[]): Route {
    return () => json({ items: ids.map((videoId) => ({ contentDetails: { videoId } })) });
  }

  it("playlistItems.list → videos.list 순서로 올바른 파라미터로 호출한다", async () => {
    const { fetchFn, calls } = fakeFetch({
      playlistItems: playlistRoute(["v1", "v2", "v3"]),
      videos: videosRoute(),
    });

    await getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn });

    expect(calls.map((u) => u.pathname.split("/").pop())).toEqual(["playlistItems", "videos"]);
    const [pl, vids] = calls;
    expect(pl.searchParams.get("part")).toBe("contentDetails");
    expect(pl.searchParams.get("playlistId")).toBe(PLAYLIST);
    expect(pl.searchParams.get("maxResults")).toBe("30");
    expect(vids.searchParams.get("part")).toBe("snippet,statistics,contentDetails");
    expect(vids.searchParams.get("id")).toBe("v1,v2,v3");
  });

  it("limit이 50을 넘으면 maxResults는 50", async () => {
    const { fetchFn, calls } = fakeFetch({
      playlistItems: playlistRoute(["v1"]),
      videos: videosRoute(),
    });

    await getRecentVideos(PLAYLIST, 80, { apiKey: KEY, fetchFn });

    expect(callsTo(calls, "playlistItems")[0].searchParams.get("maxResults")).toBe("50");
  });

  it("VideoStats로 변환하고 publishedAt 내림차순으로 정렬한다", async () => {
    const { fetchFn } = fakeFetch({
      playlistItems: playlistRoute(["old", "new", "mid"]),
      videos: () =>
        json({
          items: [
            videoItem("old", { channelId: CHANNEL_ID, publishedAt: "2026-11-01T00:00:00Z" }),
            videoItem("new", { channelId: CHANNEL_ID, publishedAt: "2026-12-01T00:00:00Z", duration: "PT10M" }),
            videoItem("mid", { channelId: CHANNEL_ID, publishedAt: "2026-11-15T00:00:00Z" }),
          ],
        }),
    });

    const videos = await getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn });

    expect(videos.map((v) => v.id)).toEqual(["new", "mid", "old"]);
    expect(videos[0]).toEqual({
      id: "new",
      title: "title new",
      description: "desc new",
      tags: ["a", "b"],
      channelId: CHANNEL_ID,
      channelTitle: "다른 채널",
      publishedAt: "2026-12-01T00:00:00Z",
      thumbnailUrl: "https://i.ytimg.com/new/high.jpg",
      viewCount: 1000,
      likeCount: 50,
      commentCount: 7,
      durationSeconds: 600,
    });
  });

  it("없는 통계는 0, 없는 태그·설명은 기본값, 썸네일은 medium 우선", async () => {
    const { fetchFn } = fakeFetch({
      playlistItems: playlistRoute(["v1"]),
      videos: () =>
        json({
          items: [
            {
              id: "v1",
              snippet: {
                title: "t",
                channelId: CHANNEL_ID,
                channelTitle: "c",
                publishedAt: "2026-12-01T00:00:00Z",
                thumbnails: {
                  default: { url: "d.jpg" },
                  medium: { url: "m.jpg" },
                  high: { url: "h.jpg" },
                },
              },
              statistics: { viewCount: "42" },
            },
          ],
        }),
    });

    const [video] = await getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn });

    expect(video.tags).toEqual([]);
    expect(video.description).toBe("");
    expect(video.viewCount).toBe(42);
    expect(video.likeCount).toBe(0);
    expect(video.commentCount).toBe(0);
    expect(video.thumbnailUrl).toBe("m.jpg");
  });

  it("썸네일이 default만 있으면 default를 쓴다", async () => {
    const item = videoItem("v1");
    const { fetchFn } = fakeFetch({
      playlistItems: playlistRoute(["v1"]),
      videos: () =>
        json({ items: [{ ...item, snippet: { ...item.snippet, thumbnails: { default: { url: "d.jpg" } } } }] }),
    });

    const [video] = await getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn });

    expect(video.thumbnailUrl).toBe("d.jpg");
  });

  it("업로드 영상이 없으면 videos.list를 호출하지 않고 빈 배열", async () => {
    const { fetchFn, calls } = fakeFetch({ playlistItems: () => json({ items: [] }) });

    const videos = await getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn });

    expect(videos).toEqual([]);
    expect(callsTo(calls, "videos")).toHaveLength(0);
  });

  it("403 quotaExceeded → QuotaExceededError", async () => {
    const { fetchFn } = fakeFetch({
      playlistItems: () => json({ error: { code: 403, errors: [{ reason: "quotaExceeded" }] } }, 403),
    });

    await expect(getRecentVideos(PLAYLIST, 30, { apiKey: KEY, fetchFn })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
  });
});

describe("searchTrending", () => {
  function searchRoute(byKeyword: Record<string, ReturnType<typeof searchItem>[]>): Route {
    return (url) => json({ items: byKeyword[url.searchParams.get("q") ?? ""] ?? [] });
  }

  it("키워드마다 정해진 파라미터로 search.list를 정확히 한 번씩 호출한다", async () => {
    const { fetchFn, calls } = fakeFetch({
      search: searchRoute({ 요리: [searchItem("v1")], "자취 요리": [searchItem("v2")], 레시피: [] }),
      videos: videosRoute(),
      channels: channelStatsRoute(),
    });

    await searchTrending(["요리", "자취 요리", "레시피"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    const searches = callsTo(calls, "search");
    expect(searches).toHaveLength(3);
    expect(searches.map((u) => u.searchParams.get("q"))).toEqual(["요리", "자취 요리", "레시피"]);
    for (const u of searches) {
      expect(u.searchParams.get("part")).toBe("snippet");
      expect(u.searchParams.get("type")).toBe("video");
      expect(u.searchParams.get("order")).toBe("viewCount");
      expect(u.searchParams.get("regionCode")).toBe("KR");
      expect(u.searchParams.get("relevanceLanguage")).toBe("ko");
      expect(u.searchParams.get("maxResults")).toBe("50");
      expect(u.searchParams.has("pageToken")).toBe(false);
    }
  });

  it("publishedAfter는 now - 7일 (ISO)", async () => {
    const { fetchFn, calls } = fakeFetch({ search: searchRoute({}) });

    await searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, { apiKey: KEY, fetchFn });

    expect(callsTo(calls, "search")[0].searchParams.get("publishedAfter")).toBe("2026-12-03T12:00:00.000Z");
  });

  it("days·perKeyword 옵션을 반영한다", async () => {
    const { fetchFn, calls } = fakeFetch({ search: searchRoute({}) });

    await searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW, days: 3, perKeyword: 5 }, {
      apiKey: KEY,
      fetchFn,
    });

    const [u] = callsTo(calls, "search");
    expect(u.searchParams.get("publishedAfter")).toBe("2026-12-07T12:00:00.000Z");
    expect(u.searchParams.get("maxResults")).toBe("5");
  });

  it("검색 결과가 없으면 videos/channels를 호출하지 않고 빈 배열", async () => {
    const { fetchFn, calls } = fakeFetch({ search: searchRoute({}) });

    const result = await searchTrending(["a", "b"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(result).toEqual([]);
    expect(callsTo(calls, "videos")).toHaveLength(0);
    expect(callsTo(calls, "channels")).toHaveLength(0);
  });

  it("영상 ID 중복을 제거하고 내 채널 영상은 제외한다", async () => {
    const { fetchFn, calls } = fakeFetch({
      search: searchRoute({
        a: [searchItem("v1", "UCx"), searchItem("mine", CHANNEL_ID), searchItem("v2", "UCy")],
        b: [searchItem("v2", "UCy"), searchItem("v3", "UCx")],
      }),
      videos: videosRoute((id) => ({ v1: "UCx", v2: "UCy", v3: "UCx" })[id] ?? "UCother"),
      channels: channelStatsRoute(),
    });

    const result = await searchTrending(["a", "b"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(result.map((v) => v.id)).toEqual(["v1", "v2", "v3"]);
    expect(callsTo(calls, "videos")[0].searchParams.get("id")).toBe("v1,v2,v3");
    const channelCall = callsTo(calls, "channels")[0];
    expect(channelCall.searchParams.get("part")).toBe("statistics");
    expect(channelCall.searchParams.get("id")).toBe("UCx,UCy");
  });

  it("TrendCandidate로 변환한다 (구독자 비공개·누락은 null)", async () => {
    const { fetchFn } = fakeFetch({
      search: searchRoute({ a: [searchItem("v1", "UCx"), searchItem("v2", "UCy"), searchItem("v3", "UCz")] }),
      videos: videosRoute((id) => ({ v1: "UCx", v2: "UCy", v3: "UCz" })[id] ?? "UCother"),
      channels: (url) => {
        expect(url.searchParams.get("id")).toBe("UCx,UCy,UCz");
        return json({
          items: [
            { id: "UCx", statistics: { subscriberCount: "777", hiddenSubscriberCount: false } },
            { id: "UCy", statistics: { hiddenSubscriberCount: true } },
          ],
        });
      },
    });

    const result = await searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(result[0]).toEqual({
      id: "v1",
      title: "title v1",
      description: "desc v1",
      tags: ["a", "b"],
      channelId: "UCx",
      channelTitle: "다른 채널",
      publishedAt: "2026-12-09T00:00:00Z",
      thumbnailUrl: "https://i.ytimg.com/v1/high.jpg",
      viewCount: 1000,
      likeCount: 50,
      commentCount: 7,
      durationSeconds: null,
      channelSubscriberCount: 777,
    });
    expect(result[1].channelSubscriberCount).toBeNull();
    expect(result[2].channelSubscriberCount).toBeNull();
  });

  it("videos.list를 contentDetails까지 요청하고 길이를 초로 담는다 (없으면 null)", async () => {
    const { fetchFn, calls } = fakeFetch({
      search: searchRoute({ a: [searchItem("v1", "UCx"), searchItem("v2", "UCx")] }),
      videos: () =>
        json({ items: [videoItem("v1", { channelId: "UCx", duration: "PT2M5S" }), videoItem("v2", { channelId: "UCx" })] }),
      channels: channelStatsRoute(),
    });

    const result = await searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(callsTo(calls, "videos")[0].searchParams.get("part")).toBe("snippet,statistics,contentDetails");
    expect(result.map((v) => v.durationSeconds)).toEqual([125, null]);
  });

  it("videos.list 결과의 채널이 내 채널이면 제외한다", async () => {
    const { fetchFn } = fakeFetch({
      search: searchRoute({ a: [searchItem("v1", "UCx"), searchItem("v2", "UCy")] }),
      videos: videosRoute((id) => (id === "v2" ? CHANNEL_ID : "UCx")),
      channels: channelStatsRoute(),
    });

    const result = await searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(result.map((v) => v.id)).toEqual(["v1"]);
  });

  it("ID가 50개를 넘으면 videos.list·channels.list를 50개씩 나눠 요청한다", async () => {
    // 키워드 4개 × 15개 = 고유 영상 60개, 각각 다른 채널
    const keywords = ["k0", "k1", "k2", "k3"];
    const byKeyword = Object.fromEntries(
      keywords.map((k, ki) => [
        k,
        Array.from({ length: 15 }, (_, i) => searchItem(`v${ki * 15 + i}`, `UCch${ki * 15 + i}`)),
      ]),
    );
    const { fetchFn, calls } = fakeFetch({
      search: searchRoute(byKeyword),
      videos: videosRoute((id) => `UCch${id.slice(1)}`),
      channels: channelStatsRoute(),
    });

    const result = await searchTrending(keywords, { excludeChannelId: CHANNEL_ID, now: NOW }, {
      apiKey: KEY,
      fetchFn,
    });

    expect(result).toHaveLength(60);
    expect(callsTo(calls, "search")).toHaveLength(4);

    const videoCalls = callsTo(calls, "videos");
    expect(videoCalls.map((u) => u.searchParams.get("id")!.split(",").length)).toEqual([50, 10]);

    const channelCalls = callsTo(calls, "channels");
    expect(channelCalls.map((u) => u.searchParams.get("id")!.split(",").length)).toEqual([50, 10]);
  });

  it("search.list가 403 quotaExceeded면 QuotaExceededError", async () => {
    const { fetchFn } = fakeFetch({
      search: () => json({ error: { code: 403, errors: [{ reason: "quotaExceeded" }] } }, 403),
    });

    await expect(
      searchTrending(["a"], { excludeChannelId: CHANNEL_ID, now: NOW }, { apiKey: KEY, fetchFn }),
    ).rejects.toBeInstanceOf(QuotaExceededError);
  });
});
