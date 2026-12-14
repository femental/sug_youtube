import {
  ChannelNotFoundError,
  MissingApiKeyError,
  QuotaExceededError,
  UpstreamError,
} from "@/lib/errors";
import type { ChannelInfo, ChannelInput, TrendCandidate, VideoStats } from "@/types";
import { parseIsoDuration } from "@/lib/duration";

export interface YoutubeDeps {
  apiKey?: string; // 기본: 호출 시점의 process.env.YOUTUBE_API_KEY
  fetchFn?: typeof fetch; // 기본: 전역 fetch
}

export interface SearchTrendingOptions {
  excludeChannelId: string;
  now: Date;
  days?: number; // 기본 7
  perKeyword?: number; // 기본 50 (search.list는 결과 수와 무관하게 호출당 100 units)
}

const BASE_URL = "https://www.googleapis.com/youtube/v3";
const MAX_IDS_PER_REQUEST = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded"]);

// ---- YouTube 응답 중 사용하는 필드만 정의 ----

interface Thumbnails {
  default?: { url?: string };
  medium?: { url?: string };
  high?: { url?: string };
}

interface ChannelStatistics {
  subscriberCount?: string;
  hiddenSubscriberCount?: boolean;
}

interface ChannelResource {
  id: string;
  snippet?: { title?: string; customUrl?: string; thumbnails?: Thumbnails };
  statistics?: ChannelStatistics;
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
}

interface VideoResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    tags?: string[];
    channelId?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: Thumbnails;
  };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
}

interface PlaylistItemResource {
  contentDetails?: { videoId?: string };
}

interface SearchResultResource {
  id?: { videoId?: string };
  snippet?: { channelId?: string };
}

interface ListResponse<T> {
  items?: T[];
}

// ---- 공통 ----

interface Client {
  apiKey: string;
  fetchFn: typeof fetch;
}

/** 키는 호출 시점에 확인한다 (모듈 로드 시 throw 금지). */
function createClient(deps: YoutubeDeps = {}): Client {
  const apiKey = deps.apiKey ?? process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new MissingApiKeyError("YOUTUBE_API_KEY");
  return { apiKey, fetchFn: deps.fetchFn ?? fetch };
}

function upstreamError(cause: unknown): UpstreamError {
  const err = new UpstreamError();
  err.cause = cause;
  return err;
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function errorReason(body: unknown): string | undefined {
  const error = (body as { error?: { errors?: { reason?: unknown }[] } } | null)?.error;
  const reason = error?.errors?.[0]?.reason;
  return typeof reason === "string" ? reason : undefined;
}

function errorMessage(body: unknown): string | undefined {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === "string" ? message : undefined;
}

/**
 * YouTube Data API GET 호출. URL에는 키가 들어 있으므로 로그·에러에 URL을 남기지 않는다.
 */
async function apiGet<T>(
  client: Client,
  resource: string,
  params: Record<string, string>,
): Promise<ListResponse<T>> {
  const query = new URLSearchParams({ ...params, key: client.apiKey });
  const url = `${BASE_URL}/${resource}?${query.toString()}`;

  let res: Response;
  try {
    res = await client.fetchFn(url);
  } catch (e) {
    throw upstreamError(e);
  }

  const body = await readJson(res);

  if (!res.ok) {
    const reason = errorReason(body);
    if (res.status === 403 && reason && QUOTA_REASONS.has(reason)) {
      throw new QuotaExceededError();
    }
    const detail = [reason, errorMessage(body)].filter(Boolean).join(": ");
    throw upstreamError(new Error(`YouTube ${resource} ${res.status}${detail ? ` (${detail})` : ""}`));
  }

  if (body === null || typeof body !== "object") {
    throw upstreamError(new Error(`YouTube ${resource}: invalid JSON response`));
  }
  return body as ListResponse<T>;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** id를 50개씩 나눠 요청하고 items를 합친다. */
async function listByIds<T>(
  client: Client,
  resource: string,
  part: string,
  ids: string[],
): Promise<T[]> {
  const responses = await Promise.all(
    chunk(ids, MAX_IDS_PER_REQUEST).map((batch) =>
      apiGet<T>(client, resource, { part, id: batch.join(",") }),
    ),
  );
  return responses.flatMap((r) => r.items ?? []);
}

function toCount(value: string | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function pickThumbnail(thumbnails: Thumbnails | undefined): string {
  return thumbnails?.medium?.url ?? thumbnails?.high?.url ?? thumbnails?.default?.url ?? "";
}

function toSubscriberCount(stats: ChannelStatistics | undefined): number | null {
  if (!stats || stats.hiddenSubscriberCount || stats.subscriberCount === undefined) return null;
  return toCount(stats.subscriberCount);
}

/** 길이(contentDetails)도 같은 호출로 받는다. part를 늘려도 할당량은 그대로(1 unit). */
const VIDEO_PARTS = "snippet,statistics,contentDetails";

function toVideoStats(item: VideoResource): VideoStats {
  const s = item.snippet ?? {};
  const stats = item.statistics ?? {};
  return {
    id: item.id,
    title: s.title ?? "",
    description: s.description ?? "",
    tags: s.tags ?? [],
    channelId: s.channelId ?? "",
    channelTitle: s.channelTitle ?? "",
    publishedAt: s.publishedAt ?? "",
    thumbnailUrl: pickThumbnail(s.thumbnails),
    viewCount: toCount(stats.viewCount),
    likeCount: toCount(stats.likeCount),
    commentCount: toCount(stats.commentCount),
    durationSeconds: parseIsoDuration(item.contentDetails?.duration),
  };
}

// ---- 공개 API ----

/** channels.list (1 unit) — 채널 정보와 업로드 재생목록 ID. */
export async function resolveChannel(input: ChannelInput, deps?: YoutubeDeps): Promise<ChannelInfo> {
  const client = createClient(deps);
  const params: Record<string, string> = { part: "snippet,statistics,contentDetails" };
  if (input.kind === "handle") params.forHandle = `@${input.value}`;
  else params.id = input.value;

  const { items } = await apiGet<ChannelResource>(client, "channels", params);
  const item = items?.[0];
  if (!item) throw new ChannelNotFoundError();

  const uploadsPlaylistId = item.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylistId) {
    throw upstreamError(new Error("YouTube channels: missing uploads playlist"));
  }

  const customUrl = item.snippet?.customUrl;
  return {
    id: item.id,
    title: item.snippet?.title ?? "",
    handle: customUrl ? customUrl.replace(/^@/, "") : null,
    subscriberCount: toSubscriberCount(item.statistics),
    uploadsPlaylistId,
    thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
  };
}

/** playlistItems.list + videos.list (2 units) — 최근 업로드 영상, publishedAt 내림차순. */
export async function getRecentVideos(
  uploadsPlaylistId: string,
  limit: number,
  deps?: YoutubeDeps,
): Promise<VideoStats[]> {
  const client = createClient(deps);
  const maxResults = Math.max(1, Math.min(Math.floor(limit), MAX_IDS_PER_REQUEST));

  const { items } = await apiGet<PlaylistItemResource>(client, "playlistItems", {
    part: "contentDetails",
    playlistId: uploadsPlaylistId,
    maxResults: String(maxResults),
  });
  const ids = (items ?? [])
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];

  const videos = await listByIds<VideoResource>(client, "videos", VIDEO_PARTS, ids);
  return videos
    .map(toVideoStats)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/**
 * 키워드별 search.list(각 100 units, 페이지네이션 없음) → videos.list + channels.list.
 * 중복·내 채널 영상을 제거한 후보를 검색 순서대로 반환한다. 점수 계산·정렬은 하지 않는다.
 */
export async function searchTrending(
  keywords: string[],
  opts: SearchTrendingOptions,
  deps?: YoutubeDeps,
): Promise<TrendCandidate[]> {
  const client = createClient(deps);
  const days = opts.days ?? 7;
  const perKeyword = Math.max(1, Math.min(opts.perKeyword ?? 50, MAX_IDS_PER_REQUEST));
  const publishedAfter = new Date(opts.now.getTime() - days * DAY_MS).toISOString();

  const searches = await Promise.all(
    keywords.map((q) =>
      apiGet<SearchResultResource>(client, "search", {
        part: "snippet",
        type: "video",
        order: "viewCount",
        regionCode: "KR",
        relevanceLanguage: "ko",
        maxResults: String(perKeyword),
        publishedAfter,
        q,
      }),
    ),
  );

  const videoIds: string[] = [];
  const seen = new Set<string>();
  for (const { items } of searches) {
    for (const item of items ?? []) {
      const id = item.id?.videoId;
      if (!id || seen.has(id) || item.snippet?.channelId === opts.excludeChannelId) continue;
      seen.add(id);
      videoIds.push(id);
    }
  }
  if (videoIds.length === 0) return [];

  const videos = (await listByIds<VideoResource>(client, "videos", VIDEO_PARTS, videoIds))
    .map(toVideoStats)
    .filter((v) => v.channelId !== opts.excludeChannelId);
  if (videos.length === 0) return [];

  // videos.list 응답 순서는 보장되지 않으므로 검색 순서로 되돌린다.
  const order = new Map(videoIds.map((id, i) => [id, i]));
  videos.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  const channelIds = [...new Set(videos.map((v) => v.channelId).filter(Boolean))];
  const channels = await listByIds<ChannelResource>(client, "channels", "statistics", channelIds);
  const subscribers = new Map(channels.map((c) => [c.id, toSubscriberCount(c.statistics)]));

  return videos.map((v) => ({ ...v, channelSubscriberCount: subscribers.get(v.channelId) ?? null }));
}
