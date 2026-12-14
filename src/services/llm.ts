import OpenAI from "openai";
import { z } from "zod";
import { LlmResponseError, MissingApiKeyError } from "@/lib/errors";
import { formatDuration, isShort } from "@/lib/duration";
import type { ChannelInfo, ChannelProfile, ContentIdea, TrendingVideo, VideoStats } from "@/types";

export const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";
export const DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b";

export type ChatClient = Pick<OpenAI, "chat">;
export interface LlmDeps {
  client?: ChatClient; // 기본: 호출 시점에 createNvidiaClient()
  model?: string; // 기본: getModel()
}

export interface TrendAnalysis {
  reasons: { videoId: string; reason: string }[];
  ideas: ContentIdea[];
}

const TIMEOUT_MS = 60_000;
const TEMPERATURE = 0.4;
const MAX_TOKENS = 2048;
/** analyzeTrends는 롱·숏 최대 20개의 reason과 아이디어를 한 번에 써야 해서 한도를 넉넉히 준다. */
const TRENDS_MAX_TOKENS = 4096;
const DESCRIPTION_LIMIT = 200;
/**
 * 추론(thinking) 모델은 답 전에 추론 토큰을 먼저 쓰는데, 이게 MAX_TOKENS를 다 써 버려
 * JSON이 잘리거나 비어 온다. NVIDIA는 chat template 인자로 추론을 끌 수 있고,
 * 지원하지 않는 모델은 이 인자를 무시한다. (OpenAI 타입에 없는 필드라 SDK가 그대로 전달한다.)
 */
const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } };

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;

// ---- 모델 / 클라이언트 ----

/** 모델 ID를 결정하는 유일한 곳. */
export function getModel(): string {
  return process.env.NVIDIA_MODEL || DEFAULT_NVIDIA_MODEL;
}

/** 키는 호출 시점에 확인한다 (모듈 로드 시 throw 금지). */
export function createNvidiaClient(): ChatClient {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) throw new MissingApiKeyError("NVIDIA_API_KEY");
  // SDK 자체 재시도는 끈다: 재시도는 아래 파이프라인의 1회뿐 (응답 시간 상한).
  return new OpenAI({ apiKey, baseURL: NVIDIA_BASE_URL, timeout: TIMEOUT_MS, maxRetries: 0 });
}

// ---- JSON 추출 ----

/** 문자열에서 첫 `{`와 짝이 맞는 `}`까지 잘라낸다. 문자열 리터럴 안의 중괄호는 무시한다. */
function sliceBalancedObject(text: string): string {
  const start = text.indexOf("{");
  if (start === -1) throw new Error("응답에서 JSON 객체를 찾지 못했어요.");

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error("JSON 객체의 중괄호가 닫히지 않았어요.");
}

/**
 * LLM 응답 텍스트에서 JSON 값을 꺼낸다 (순수 함수).
 * `<think>` 블록 제거 → 코드 펜스 안쪽 우선 → 첫 `{`부터 짝이 맞는 `}`까지 → JSON.parse. 실패하면 throw.
 */
export function extractJson(text: string): unknown {
  let body = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
  // 여는 태그 없이 닫는 태그만 남는 모델도 있다.
  const closeIdx = body.toLowerCase().lastIndexOf("</think>");
  if (closeIdx !== -1) body = body.slice(closeIdx + "</think>".length);

  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(body);
  if (fence) body = fence[1];

  return JSON.parse(sliceBalancedObject(body));
}

// ---- 출력 검증 파이프라인 (공통) ----

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

function llmError(cause: unknown): LlmResponseError {
  const err = new LlmResponseError();
  err.cause = cause;
  return err;
}

/**
 * 호출 → JSON 추출 → zod 검증. 추출·검증이 실패하면 이전 응답과 실패 이유를 붙여 딱 1회 재시도한다.
 * API 호출 자체가 실패하면 재시도 없이 LlmResponseError.
 */
async function completeJson<T>(
  deps: LlmDeps,
  system: string,
  user: string,
  schema: z.ZodType<T>,
  maxTokens: number = MAX_TOKENS,
): Promise<T> {
  const client = deps.client ?? createNvidiaClient();
  const model = deps.model ?? getModel();
  const messages: Message[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  const maxAttempts = 2;
  let lastFailure = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let content: string;
    let truncated: boolean;
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [...messages], // 호출마다 스냅샷 (이후 재시도용 push가 이전 요청에 섞이지 않게)
        temperature: TEMPERATURE,
        max_tokens: maxTokens,
        ...NO_THINKING,
      } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);
      content = res.choices[0]?.message?.content ?? "";
      truncated = res.choices[0]?.finish_reason === "length";
    } catch (e) {
      throw llmError(e);
    }

    if (truncated) {
      // 잘린 JSON은 파싱 실패로만 보이므로, 원인을 따로 알려 더 짧게 쓰도록 재시도한다.
      lastFailure = `응답이 길이 한도(max_tokens)에서 잘렸어요. 문장을 더 짧게 써 주세요.`;
      messages.push({ role: "assistant", content }, retryMessage(lastFailure));
      continue;
    }

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch (e) {
      lastFailure = `JSON 파싱 실패: ${e instanceof Error ? e.message : String(e)}`;
      messages.push({ role: "assistant", content }, retryMessage(lastFailure));
      continue;
    }

    const result = schema.safeParse(parsed);
    if (result.success) return result.data;

    lastFailure = `스키마 검증 실패: ${formatIssues(result.error)}`;
    messages.push({ role: "assistant", content }, retryMessage(lastFailure));
  }

  throw llmError(new Error(lastFailure));
}

function retryMessage(reason: string): Message {
  return {
    role: "user",
    content: `이전 응답을 사용할 수 없어요. 이유: ${reason}\n설명 없이 지정한 스키마에 맞는 JSON 객체 하나만 다시 출력하세요.`,
  };
}

function systemPrompt(task: string, schemaExample: string): string {
  return [
    "당신은 한국 유튜브 트렌드 분석가입니다.",
    task,
    "모든 문자열 값은 한국어로 작성하세요.",
    "설명, 인사말, 마크다운 없이 아래 스키마를 따르는 JSON 객체 하나만 출력하세요.",
    "",
    schemaExample,
  ].join("\n");
}

// ---- profileChannel ----

const nonEmpty = z.string().trim().min(1);

const channelProfileSchema = z.object({
  summary: nonEmpty,
  topics: z.array(nonEmpty).min(1).max(5),
  format: nonEmpty,
  audience: nonEmpty,
  keywords: z.array(nonEmpty).length(3),
});

const PROFILE_SCHEMA_EXAMPLE = `{
  "summary": "채널을 1~2문장으로 요약",
  "topics": ["주요 주제 1~5개"],
  "format": "영상 포맷 (예: 10분 내외 브이로그)",
  "audience": "타깃 시청자",
  "keywords": ["검색어1", "검색어2", "검색어3"]
}
keywords는 정확히 3개이며, 각각 YouTube 검색창에 그대로 넣을 짧은 한국어 구입니다.`;

export async function profileChannel(
  channel: ChannelInfo,
  videos: VideoStats[],
  deps: LlmDeps = {},
): Promise<ChannelProfile> {
  const videoLines = videos.map((v, i) =>
    [
      `${i + 1}. 제목: ${v.title}`,
      `   태그: ${v.tags.length ? v.tags.join(", ") : "(없음)"}`,
      `   설명: ${v.description.slice(0, DESCRIPTION_LIMIT).replace(/\s+/g, " ").trim() || "(없음)"}`,
      `   조회수: ${v.viewCount}`,
    ].join("\n"),
  );
  const user = [`채널: ${channel.title}`, `최근 영상 ${videos.length}개:`, ...videoLines].join("\n");

  return completeJson(
    deps,
    systemPrompt(
      "유튜브 채널의 최근 영상 목록을 읽고 채널의 주제, 포맷, 타깃 시청자를 파악해 요약하세요.",
      PROFILE_SCHEMA_EXAMPLE,
    ),
    user,
    channelProfileSchema,
  );
}

// ---- analyzeTrends ----

const trendAnalysisSchema = z.object({
  reasons: z.array(z.object({ videoId: nonEmpty, reason: nonEmpty })),
  ideas: z
    .array(
      z.object({
        title: nonEmpty,
        description: nonEmpty,
        format: z.enum(["short", "long"]),
        referenceVideoIds: z.array(z.string()),
      }),
    )
    .min(3)
    .max(5),
});

const TRENDS_SCHEMA_EXAMPLE = `{
  "reasons": [
    { "videoId": "입력에 있는 videoId", "reason": "이 영상이 뜬 이유 한 문장" }
  ],
  "ideas": [
    {
      "title": "영상 제목안",
      "description": "어떤 영상인지, 왜 이 채널에 맞는지 설명",
      "format": "short 또는 long (이 아이디어를 숏/롱 중 어떤 형식으로 만들지)",
      "referenceVideoIds": ["참고한 입력 영상의 videoId"]
    }
  ]
}
reasons는 입력 영상마다 하나씩, ideas는 3~5개입니다. videoId는 입력에 있는 값만 쓰세요.`;

export async function analyzeTrends(
  profile: ChannelProfile,
  trending: TrendingVideo[],
  deps: LlmDeps = {},
): Promise<TrendAnalysis> {
  if (trending.length === 0) return { reasons: [], ideas: [] };

  const longs = trending.filter((v) => !isShort(v.durationSeconds));
  const shorts = trending.filter((v) => isShort(v.durationSeconds));
  const videoLine = (v: TrendingVideo, i: number) =>
    [
      `${i + 1}. videoId: ${v.id}`,
      `   제목: ${v.title}`,
      `   채널: ${v.channelTitle}`,
      `   형식: ${isShort(v.durationSeconds) ? "숏" : "롱"} (${formatDuration(v.durationSeconds)})`,
      `   조회수: ${v.viewCount}`,
      `   시간당 조회수: ${Math.round(v.metrics.viewsPerHour * 10) / 10}`,
      `   구독자 대비 조회수 배수: ${
        v.metrics.outlierRatio === null ? "알 수 없음" : Math.round(v.metrics.outlierRatio * 10) / 10
      }`,
      `   태그: ${v.tags.length ? v.tags.join(", ") : "(없음)"}`,
    ].join("\n");
  const instructions = [
    `reasons는 롱·숏 모두 합쳐 정확히 ${trending.length}개, 입력 영상마다 하나씩 쓰세요.`,
    ...(shorts.length > 0
      ? ['숏 영상 목록이 있으니 ideas 중 "format": "short"인 아이디어를 최소 1개 포함하세요.']
      : []),
    "각 아이디어의 format은 참고한 영상의 형식과 내 채널 포맷에 맞추세요.",
  ];
  const user = [
    "[내 채널 프로필]",
    `요약: ${profile.summary}`,
    `주제: ${profile.topics.join(", ")}`,
    `포맷: ${profile.format}`,
    `타깃 시청자: ${profile.audience}`,
    `키워드: ${profile.keywords.join(", ")}`,
    "",
    `[최근 7일 비슷한 주제에서 뜨는 영상 ${trending.length}개]`,
    `[롱 영상 ${longs.length}개]`,
    ...longs.map((v, i) => videoLine(v, i)),
    `[숏 영상 ${shorts.length}개]`,
    ...shorts.map((v, i) => videoLine(v, longs.length + i)),
    "",
    "[지시]",
    ...instructions,
  ].join("\n");

  const result = await completeJson(
    deps,
    systemPrompt(
      "내 채널 프로필과 최근 뜨는 영상 목록을 보고, 각 영상이 왜 떴는지 한 문장으로 분석하고 내 채널에 맞는 콘텐츠 아이디어를 추천하세요.",
      TRENDS_SCHEMA_EXAMPLE,
    ),
    user,
    trendAnalysisSchema,
    TRENDS_MAX_TOKENS,
  );

  // 환각 ID 제거: 입력에 없는 videoId는 버린다.
  const known = new Set(trending.map((v) => v.id));
  return {
    reasons: result.reasons.filter((r) => known.has(r.videoId)),
    ideas: result.ideas.map((idea) => ({
      ...idea,
      referenceVideoIds: idea.referenceVideoIds.filter((id) => known.has(id)),
    })),
  };
}
