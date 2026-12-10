import { z } from "zod";
import { AppError, InvalidInputError } from "@/lib/errors";
import { parseChannelInput } from "@/lib/parse-channel-input";
import { rankByViralScore } from "@/lib/viral-score";
import * as llm from "@/services/llm";
import * as youtube from "@/services/youtube";
import type { AnalysisResult, ApiErrorBody } from "@/types";

export interface AnalyzeDeps {
  resolveChannel: typeof youtube.resolveChannel;
  getRecentVideos: typeof youtube.getRecentVideos;
  searchTrending: typeof youtube.searchTrending;
  profileChannel: typeof llm.profileChannel;
  analyzeTrends: typeof llm.analyzeTrends;
  now: () => Date;
}

export const defaultDeps: AnalyzeDeps = {
  resolveChannel: youtube.resolveChannel,
  getRecentVideos: youtube.getRecentVideos,
  searchTrending: youtube.searchTrending,
  profileChannel: llm.profileChannel,
  analyzeTrends: llm.analyzeTrends,
  now: () => new Date(),
};

export interface AnalysisResponse {
  status: number;
  body: AnalysisResult | ApiErrorBody;
}

const RECENT_VIDEO_LIMIT = 30;
const TRENDING_LIMIT = 10;
const INTERNAL_ERROR_MESSAGE = "알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.";

const requestSchema = z.object({ channel: z.string() });

/** POST /api/analyze 본문을 받아 채널 분석 → 트렌드 검색 → LLM 분석을 순서대로 수행한다. */
export async function runAnalysis(
  body: unknown,
  deps: AnalyzeDeps = defaultDeps,
): Promise<AnalysisResponse> {
  try {
    const parsedBody = requestSchema.safeParse(body);
    const input = parsedBody.success ? parseChannelInput(parsedBody.data.channel) : null;
    if (!input) throw new InvalidInputError();

    const now = deps.now();

    const channel = await deps.resolveChannel(input);
    const videos = await deps.getRecentVideos(channel.uploadsPlaylistId, RECENT_VIDEO_LIMIT);
    const profile = await deps.profileChannel(channel, videos);

    const candidates = await deps.searchTrending(profile.keywords, {
      excludeChannelId: channel.id,
      now,
    });
    const top = rankByViralScore(candidates, now, TRENDING_LIMIT);

    const { reasons, ideas } = await deps.analyzeTrends(profile, top);
    const reasonById = new Map(reasons.map((r) => [r.videoId, r.reason]));
    const trending = top.map((v) => ({ ...v, reason: reasonById.get(v.id) ?? null }));

    const result: AnalysisResult = {
      channel,
      profile,
      trending,
      ideas,
      generatedAt: now.toISOString(),
    };
    return { status: 200, body: result };
  } catch (err) {
    return toErrorResponse(err);
  }
}

function toErrorResponse(err: unknown): AnalysisResponse {
  if (err instanceof AppError) {
    return { status: err.status, body: { error: { code: err.code, message: err.message } } };
  }
  // 내부 정보는 서버 로그에만 남기고 응답에는 고정 문구만 보낸다.
  console.error("[api/analyze] unexpected error", err);
  return {
    status: 500,
    body: { error: { code: "INTERNAL_ERROR", message: INTERNAL_ERROR_MESSAGE } },
  };
}
