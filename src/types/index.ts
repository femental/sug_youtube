export type ChannelInput =
  | { kind: "handle"; value: string } // "@" 없이 저장
  | { kind: "id"; value: string }; // "UC..."

export interface ChannelInfo {
  id: string;
  title: string;
  handle: string | null;
  subscriberCount: number | null; // 비공개면 null
  uploadsPlaylistId: string;
  thumbnailUrl: string;
}

export interface VideoStats {
  id: string;
  title: string;
  description: string;
  tags: string[];
  channelId: string;
  channelTitle: string;
  publishedAt: string; // ISO 8601
  thumbnailUrl: string;
  viewCount: number; // 비공개면 0
  likeCount: number; // 비공개면 0
  commentCount: number; // 비공개면 0
  /** 영상 길이(초). 라이브·예정 등으로 알 수 없으면 null */
  durationSeconds: number | null;
}

export interface ChannelProfile {
  summary: string;
  topics: string[];
  format: string;
  audience: string;
  keywords: string[]; // 정확히 3개
}

export interface ViralMetrics {
  viewsPerHour: number;
  engagementRate: number;
  outlierRatio: number | null; // 구독자 수를 모르면 null
  viralScore: number; // 0~100 정수
}

export interface TrendCandidate extends VideoStats {
  channelSubscriberCount: number | null;
}

export interface TrendingVideo extends TrendCandidate {
  metrics: ViralMetrics;
  reason: string | null;
}

export interface ContentIdea {
  title: string;
  description: string;
  /** 이 아이디어를 숏/롱 중 어떤 형식으로 만들지 */
  format: "short" | "long";
  referenceVideoIds: string[];
}

export interface AnalysisResult {
  channel: ChannelInfo;
  profile: ChannelProfile;
  /** 숏(180초 이하)·롱을 따로 점수 매긴 각 상위 목록 */
  trending: { long: TrendingVideo[]; short: TrendingVideo[] };
  ideas: ContentIdea[];
  generatedAt: string;
}

export type ErrorCode =
  | "INVALID_INPUT"
  | "CHANNEL_NOT_FOUND"
  | "MISSING_API_KEY"
  | "QUOTA_EXCEEDED"
  | "LLM_FAILED"
  | "UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string };
}
