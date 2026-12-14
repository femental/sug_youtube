import type OpenAI from "openai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LlmResponseError, MissingApiKeyError } from "@/lib/errors";
import type { ChannelInfo, ChannelProfile, TrendingVideo, VideoStats } from "@/types";
import {
  analyzeTrends,
  type ChatClient,
  createNvidiaClient,
  DEFAULT_NVIDIA_MODEL,
  extractJson,
  getModel,
  NVIDIA_BASE_URL,
  profileChannel,
} from "./llm";

afterEach(() => {
  vi.unstubAllEnvs();
});

// ---- 가짜 LLM 클라이언트 ----

interface CreateParams {
  model: string;
  messages: { role: string; content: string }[];
  temperature?: number;
  max_tokens?: number;
  response_format?: unknown;
  chat_template_kwargs?: Record<string, unknown>;
}

function completion(content: string | null, finishReason = "stop") {
  return { choices: [{ message: { role: "assistant", content }, finish_reason: finishReason }] };
}

/** 길이 제한(max_tokens)에 걸려 잘린 응답 */
class Truncated {
  constructor(readonly content: string) {}
}

/** 응답 문자열을 순서대로 돌려주는 가짜 클라이언트. Error를 넣으면 reject한다. */
function fakeClient(...responses: (string | null | Error | Truncated)[]) {
  const create = vi.fn<(params: CreateParams) => Promise<ReturnType<typeof completion>>>(async () => {
    const next = responses.shift();
    if (next === undefined) throw new Error("unexpected extra call");
    if (next instanceof Error) throw next;
    if (next instanceof Truncated) return completion(next.content, "length");
    return completion(next);
  });
  const client = { chat: { completions: { create } } } as unknown as ChatClient;
  return { client, create };
}

function paramsOf(create: ReturnType<typeof fakeClient>["create"], call = 0): CreateParams {
  return create.mock.calls[call][0];
}

function promptText(params: CreateParams): string {
  return params.messages.map((m) => m.content).join("\n");
}

// ---- 픽스처 ----

const CHANNEL: ChannelInfo = {
  id: "UCabcdefghijklmnopqrstuv",
  title: "요리하는 민수",
  handle: "minsu_cook",
  subscriberCount: 12000,
  uploadsPlaylistId: "UUabcdefghijklmnopqrstuv",
  thumbnailUrl: "https://yt3/ch.jpg",
};

function video(i: number, overrides: Partial<VideoStats> = {}): VideoStats {
  return {
    id: `vid${i}`,
    title: `자취생 10분 요리 ${i}`,
    description: `설명 ${i}`,
    tags: ["자취요리", "간단요리"],
    channelId: CHANNEL.id,
    channelTitle: CHANNEL.title,
    publishedAt: "2026-12-01T00:00:00.000Z",
    thumbnailUrl: `https://i.ytimg.com/${i}.jpg`,
    viewCount: 1000 * i,
    likeCount: 10 * i,
    commentCount: i,
    durationSeconds: 600,
    ...overrides,
  };
}

const PROFILE: ChannelProfile = {
  summary: "자취생을 위한 간단한 요리 레시피 채널이에요.",
  topics: ["자취 요리", "간단 레시피"],
  format: "10분 내외 레시피 영상",
  audience: "20대 자취생",
  keywords: ["자취 요리", "간단 레시피", "10분 요리"],
};

const VALID_PROFILE_JSON = JSON.stringify(PROFILE);

function trending(id: string, overrides: Partial<TrendingVideo> = {}): TrendingVideo {
  return {
    ...video(1),
    id,
    title: `뜨는 영상 ${id}`,
    channelId: `UC_other_${id}`,
    channelTitle: `다른 채널 ${id}`,
    channelSubscriberCount: 5000,
    metrics: { viewsPerHour: 1234.5, engagementRate: 0.05, outlierRatio: 40, viralScore: 88 },
    reason: null,
    ...overrides,
  };
}

const TRENDING = [trending("t1"), trending("t2"), trending("t3")];

function idea(n: number, refs: string[] = ["t1"], format: string = "long") {
  return { title: `아이디어 ${n}`, description: `설명 ${n}`, format, referenceVideoIds: refs };
}

const VALID_TRENDS = {
  reasons: [
    { videoId: "t1", reason: "자극적인 썸네일 덕분이에요." },
    { videoId: "t2", reason: "시즌 이슈를 빠르게 다뤘어요." },
  ],
  ideas: [idea(1), idea(2), idea(3)],
};

// ---- extractJson ----

describe("extractJson", () => {
  it("순수 JSON을 파싱한다", () => {
    expect(extractJson('{"a":1,"b":[1,2]}')).toEqual({ a: 1, b: [1, 2] });
  });

  it("```json 펜스 안쪽을 파싱한다", () => {
    const text = '여기 결과예요.\n```json\n{"a":1}\n```\n도움이 되길 바라요.';
    expect(extractJson(text)).toEqual({ a: 1 });
  });

  it("언어 표기 없는 ``` 펜스도 처리한다", () => {
    expect(extractJson('```\n{"a":2}\n```')).toEqual({ a: 2 });
  });

  it("앞뒤 잡담이 있으면 첫 { 부터 짝이 맞는 } 까지 파싱한다", () => {
    const text = '물론이죠! 결과는 {"a":{"b":"x}y"}} 입니다. 끝 }';
    expect(extractJson(text)).toEqual({ a: { b: "x}y" } });
  });

  it("<think> 블록을 제거한다", () => {
    const text = '<think>음 {"wrong":true} 을 쓸까?</think>\n{"a":3}';
    expect(extractJson(text)).toEqual({ a: 3 });
  });

  it("<think> 제거 후 펜스를 처리한다", () => {
    const text = '<think>생각 중</think>```json\n{"a":4}\n```';
    expect(extractJson(text)).toEqual({ a: 4 });
  });

  it("깨진 JSON이면 throw 한다", () => {
    expect(() => extractJson('{"a":1,')).toThrow();
    expect(() => extractJson('{"a":}')).toThrow();
  });

  it("JSON이 없으면 throw 한다", () => {
    expect(() => extractJson("죄송하지만 도와드릴 수 없어요.")).toThrow();
    expect(() => extractJson("")).toThrow();
  });
});

// ---- 모델 / 클라이언트 ----

describe("getModel", () => {
  it("NVIDIA_MODEL이 없으면 기본 모델을 쓴다", () => {
    vi.stubEnv("NVIDIA_MODEL", undefined);
    expect(getModel()).toBe(DEFAULT_NVIDIA_MODEL);
  });

  it("기본 모델은 NVIDIA 카탈로그에 있는 nvidia/nemotron-3.5-lightning-30b-a3b다", () => {
    expect(DEFAULT_NVIDIA_MODEL).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
  });

  it("NVIDIA_MODEL이 빈 문자열이면 기본 모델을 쓴다", () => {
    vi.stubEnv("NVIDIA_MODEL", "");
    expect(getModel()).toBe(DEFAULT_NVIDIA_MODEL);
  });

  it("NVIDIA_MODEL이 있으면 그 값을 쓴다", () => {
    vi.stubEnv("NVIDIA_MODEL", "vendor/custom-model");
    expect(getModel()).toBe("vendor/custom-model");
  });
});

describe("createNvidiaClient", () => {
  it("NVIDIA_API_KEY가 없으면 MissingApiKeyError를 던진다", () => {
    vi.stubEnv("NVIDIA_API_KEY", undefined);
    let error: unknown;
    try {
      createNvidiaClient();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(MissingApiKeyError);
    expect((error as MissingApiKeyError).envName).toBe("NVIDIA_API_KEY");
  });

  it("NVIDIA_API_KEY가 빈 문자열이어도 MissingApiKeyError를 던진다", () => {
    vi.stubEnv("NVIDIA_API_KEY", "");
    expect(() => createNvidiaClient()).toThrow(MissingApiKeyError);
  });

  it("키가 있으면 NVIDIA baseURL·60초 timeout 클라이언트를 만든다 (네트워크 호출 없음)", () => {
    vi.stubEnv("NVIDIA_API_KEY", "nvapi-test");
    const client = createNvidiaClient() as OpenAI;
    expect(client.baseURL).toBe(NVIDIA_BASE_URL);
    expect(client.timeout).toBe(60_000);
    expect(typeof client.chat.completions.create).toBe("function");
  });
});

// ---- profileChannel ----

describe("profileChannel", () => {
  const videos = [video(1), video(2)];

  it("정상 응답을 파싱해 ChannelProfile을 반환한다", async () => {
    const { client, create } = fakeClient("```json\n" + VALID_PROFILE_JSON + "\n```");
    const profile = await profileChannel(CHANNEL, videos, { client });
    expect(profile).toEqual(PROFILE);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("요청에 getModel() 모델과 고정 파라미터를 쓰고 response_format은 쓰지 않는다", async () => {
    vi.stubEnv("NVIDIA_MODEL", undefined);
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(CHANNEL, videos, { client });
    const params = paramsOf(create);
    expect(params.model).toBe(getModel());
    expect(params.model).toBe(DEFAULT_NVIDIA_MODEL);
    expect(params.temperature).toBe(0.4);
    expect(params.max_tokens).toBe(2048);
    expect(params).not.toHaveProperty("response_format");
  });

  it("추론(thinking)을 끄고 요청한다: 추론이 max_tokens를 다 써서 JSON이 잘리는 것을 막는다", async () => {
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(CHANNEL, videos, { client });
    expect(paramsOf(create).chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("NVIDIA_MODEL 환경변수가 있으면 그 모델로 요청한다", async () => {
    vi.stubEnv("NVIDIA_MODEL", "vendor/custom-model");
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(CHANNEL, videos, { client });
    expect(paramsOf(create).model).toBe("vendor/custom-model");
  });

  it("deps.model이 있으면 그 모델로 요청한다", async () => {
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(CHANNEL, videos, { client, model: "vendor/injected" });
    expect(paramsOf(create).model).toBe("vendor/injected");
  });

  it("시스템 프롬프트는 한국어·JSON 하나만 출력하도록 지시하고 스키마 예시를 포함한다", async () => {
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(CHANNEL, videos, { client });
    const system = paramsOf(create).messages[0];
    expect(system.role).toBe("system");
    expect(system.content).toContain("한국어");
    expect(system.content).toContain("JSON");
    for (const field of ["summary", "topics", "format", "audience", "keywords"]) {
      expect(system.content).toContain(`"${field}"`);
    }
  });

  it("채널 제목과 영상별 제목·태그·조회수, 설명 앞 200자만 프롬프트에 넣는다", async () => {
    const longDescription = "가".repeat(200) + "잘려야하는뒷부분";
    const { client, create } = fakeClient(VALID_PROFILE_JSON);
    await profileChannel(
      CHANNEL,
      [video(1, { description: longDescription, tags: ["태그하나", "태그둘"], viewCount: 98765 })],
      { client },
    );
    const text = promptText(paramsOf(create));
    expect(text).toContain(CHANNEL.title);
    expect(text).toContain("자취생 10분 요리 1");
    expect(text).toContain("태그하나");
    expect(text).toContain("98765");
    expect(text).toContain("가".repeat(200));
    expect(text).not.toContain("잘려야하는뒷부분");
  });

  it("첫 응답이 깨진 JSON이면 이전 응답과 실패 이유를 붙여 1회 재시도해 성공한다", async () => {
    const broken = '{"summary": "깨진';
    const { client, create } = fakeClient(broken, VALID_PROFILE_JSON);
    const profile = await profileChannel(CHANNEL, videos, { client });
    expect(profile).toEqual(PROFILE);
    expect(create).toHaveBeenCalledTimes(2);

    const first = paramsOf(create, 0).messages;
    const retry = paramsOf(create, 1).messages;
    expect(retry.length).toBe(first.length + 2);
    expect(retry.slice(0, first.length)).toEqual(first);
    expect(retry[first.length]).toEqual({ role: "assistant", content: broken });
    expect(retry[first.length + 1].role).toBe("user");
    expect(retry[first.length + 1].content).toContain("JSON");
  });

  it("재시도도 실패하면 LlmResponseError를 던지고 호출은 정확히 2회다", async () => {
    const { client, create } = fakeClient("JSON 아님", "여전히 아님");
    await expect(profileChannel(CHANNEL, videos, { client })).rejects.toBeInstanceOf(
      LlmResponseError,
    );
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("keywords가 2개면 검증 실패로 재시도한다 (실패 이유에 keywords 포함)", async () => {
    const twoKeywords = JSON.stringify({ ...PROFILE, keywords: ["자취 요리", "간단 레시피"] });
    const { client, create } = fakeClient(twoKeywords, VALID_PROFILE_JSON);
    const profile = await profileChannel(CHANNEL, videos, { client });
    expect(profile.keywords).toHaveLength(3);
    expect(create).toHaveBeenCalledTimes(2);
    const retry = paramsOf(create, 1).messages;
    expect(retry[retry.length - 1].content).toContain("keywords");
  });

  it("keywords가 계속 2개면 LlmResponseError", async () => {
    const twoKeywords = JSON.stringify({ ...PROFILE, keywords: ["a", "b"] });
    const { client, create } = fakeClient(twoKeywords, twoKeywords);
    await expect(profileChannel(CHANNEL, videos, { client })).rejects.toBeInstanceOf(
      LlmResponseError,
    );
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("topics가 비었거나 5개를 넘으면 검증 실패다", async () => {
    const empty = JSON.stringify({ ...PROFILE, topics: [] });
    const many = JSON.stringify({ ...PROFILE, topics: ["1", "2", "3", "4", "5", "6"] });
    const { client } = fakeClient(empty, many);
    await expect(profileChannel(CHANNEL, videos, { client })).rejects.toBeInstanceOf(
      LlmResponseError,
    );
  });

  it("content가 null이면 재시도 경로를 탄다", async () => {
    const { client, create } = fakeClient(null, VALID_PROFILE_JSON);
    await expect(profileChannel(CHANNEL, videos, { client })).resolves.toEqual(PROFILE);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("API 호출 자체가 실패하면 cause를 담은 LlmResponseError를 던지고 재시도하지 않는다", async () => {
    const apiError = new Error("503 Service Unavailable");
    const { client, create } = fakeClient(apiError);
    const error = await profileChannel(CHANNEL, videos, { client }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmResponseError);
    expect((error as LlmResponseError).cause).toBe(apiError);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("재시도 중 API 호출이 실패해도 LlmResponseError다", async () => {
    const { client, create } = fakeClient("깨짐", new Error("timeout"));
    await expect(profileChannel(CHANNEL, videos, { client })).rejects.toBeInstanceOf(
      LlmResponseError,
    );
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("client 주입이 없고 NVIDIA_API_KEY도 없으면 MissingApiKeyError를 던진다", async () => {
    vi.stubEnv("NVIDIA_API_KEY", undefined);
    await expect(profileChannel(CHANNEL, videos)).rejects.toBeInstanceOf(MissingApiKeyError);
  });
});

// ---- analyzeTrends ----

describe("analyzeTrends", () => {
  it("정상 응답을 파싱해 reasons와 ideas를 반환한다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    const result = await analyzeTrends(PROFILE, TRENDING, { client });
    expect(result).toEqual(VALID_TRENDS);
    expect(create).toHaveBeenCalledTimes(1);
    expect(paramsOf(create).model).toBe(getModel());
  });

  it("시스템 프롬프트에 스키마 예시를 포함한다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(PROFILE, TRENDING, { client });
    const system = paramsOf(create).messages[0];
    expect(system.role).toBe("system");
    expect(system.content).toContain("한국어");
    for (const field of ["reasons", "videoId", "reason", "ideas", "title", "description", "format", "referenceVideoIds"]) {
      expect(system.content).toContain(`"${field}"`);
    }
  });

  it("프로필과 영상별 videoId·제목·채널명·조회수·시간당 조회수·구독자 대비 배수·태그를 프롬프트에 넣는다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(
      PROFILE,
      [
        trending("abc123", {
          viewCount: 543210,
          tags: ["트렌드태그"],
          metrics: { viewsPerHour: 4321, engagementRate: 0.1, outlierRatio: 12.5, viralScore: 90 },
        }),
      ],
      { client },
    );
    const text = promptText(paramsOf(create));
    expect(text).toContain(PROFILE.summary);
    expect(text).toContain(PROFILE.keywords[0]);
    expect(text).toContain("abc123");
    expect(text).toContain("뜨는 영상 abc123");
    expect(text).toContain("다른 채널 abc123");
    expect(text).toContain("543210");
    expect(text).toContain("4321");
    expect(text).toContain("12.5");
    expect(text).toContain("트렌드태그");
  });

  it("영상이 롱·숏 합쳐 20개라 응답 길이 한도를 profileChannel보다 넉넉히(4096) 준다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(PROFILE, TRENDING, { client });
    expect(paramsOf(create).max_tokens).toBe(4096);
  });

  it("응답이 길이 한도에서 잘리면 그 이유를 알려 재시도한다", async () => {
    const full = JSON.stringify(VALID_TRENDS);
    const { client, create } = fakeClient(new Truncated(full.slice(0, 40)), full);
    const result = await analyzeTrends(PROFILE, TRENDING, { client });
    expect(result).toEqual(VALID_TRENDS);
    expect(create).toHaveBeenCalledTimes(2);
    expect(promptText(paramsOf(create, 1))).toContain("길이 한도");
  });

  it("롱·숏 영상을 따로 묶어 개수와 함께 보여주고, reasons를 전부 쓰라고 지시한다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(
      PROFILE,
      [
        trending("l1", { durationSeconds: 600 }),
        trending("l2", { durationSeconds: 900 }),
        trending("s1", { durationSeconds: 45 }),
      ],
      { client },
    );
    const text = promptText(paramsOf(create));
    expect(text).toContain("[롱 영상 2개]");
    expect(text).toContain("[숏 영상 1개]");
    expect(text.indexOf("[숏 영상 1개]")).toBeLessThan(text.indexOf("videoId: s1"));
    expect(text.indexOf("[숏 영상 1개]")).toBeGreaterThan(text.indexOf("videoId: l2"));
    expect(text).toContain("reasons는 롱·숏 모두 합쳐 정확히 3개");
  });

  it("숏 영상이 있으면 숏 아이디어를 최소 1개 내라고 지시하고, 없으면 지시하지 않는다", async () => {
    const withShort = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(PROFILE, [trending("l1"), trending("s1", { durationSeconds: 45 })], {
      client: withShort.client,
    });
    expect(promptText(paramsOf(withShort.create))).toContain('"format": "short"인 아이디어를 최소 1개');

    const longOnly = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(PROFILE, [trending("l1")], { client: longOnly.client });
    expect(promptText(paramsOf(longOnly.create))).not.toContain('"format": "short"인 아이디어를 최소 1개');
  });

  it("아이디어의 format(short/long)을 그대로 담는다", async () => {
    const response = { ...VALID_TRENDS, ideas: [idea(1, ["t1"], "short"), idea(2), idea(3, ["t2"], "short")] };
    const { client } = fakeClient(JSON.stringify(response));
    const result = await analyzeTrends(PROFILE, TRENDING, { client });
    expect(result.ideas.map((i) => i.format)).toEqual(["short", "long", "short"]);
  });

  it.each([
    ["빠지면", (i: Record<string, unknown>) => ({ title: i.title, description: i.description, referenceVideoIds: i.referenceVideoIds })],
    ["medium이면", (i: Record<string, unknown>) => ({ ...i, format: "medium" })],
  ])("아이디어 format이 %s 재시도하고, 계속 틀리면 LlmResponseError", async (_, broken) => {
    const bad = JSON.stringify({ ...VALID_TRENDS, ideas: [broken(idea(1)), idea(2), idea(3)] });
    const { client, create } = fakeClient(bad, bad);
    await expect(analyzeTrends(PROFILE, TRENDING, { client })).rejects.toBeInstanceOf(LlmResponseError);
    expect(create).toHaveBeenCalledTimes(2);
    expect(promptText(paramsOf(create, 1))).toContain("format");
  });

  it("영상마다 숏/롱 형식과 길이를 프롬프트에 넣는다", async () => {
    const { client, create } = fakeClient(JSON.stringify(VALID_TRENDS));
    await analyzeTrends(
      PROFILE,
      [trending("short1", { durationSeconds: 45 }), trending("long1", { durationSeconds: 600 })],
      { client },
    );
    const text = promptText(paramsOf(create));
    expect(text).toContain("형식: 숏 (0:45)");
    expect(text).toContain("형식: 롱 (10:00)");
  });

  it("입력에 없는 videoId의 reason은 버리고 referenceVideoIds에서 모르는 ID를 제거한다", async () => {
    const response = {
      reasons: [
        { videoId: "t1", reason: "이유 1" },
        { videoId: "ghost", reason: "환각" },
        { videoId: "t3", reason: "이유 3" },
      ],
      ideas: [idea(1, ["t1", "ghost"]), idea(2, ["nope"]), idea(3, ["t2", "t3"])],
    };
    const { client } = fakeClient(JSON.stringify(response));
    const result = await analyzeTrends(PROFILE, TRENDING, { client });
    expect(result.reasons).toEqual([
      { videoId: "t1", reason: "이유 1" },
      { videoId: "t3", reason: "이유 3" },
    ]);
    expect(result.ideas.map((i) => i.referenceVideoIds)).toEqual([["t1"], [], ["t2", "t3"]]);
  });

  it("ideas가 3개 미만이면 재시도한다", async () => {
    const tooFew = { ...VALID_TRENDS, ideas: [idea(1), idea(2)] };
    const { client, create } = fakeClient(JSON.stringify(tooFew), JSON.stringify(VALID_TRENDS));
    const result = await analyzeTrends(PROFILE, TRENDING, { client });
    expect(result.ideas).toHaveLength(3);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("ideas가 5개를 넘으면 계속 실패 시 LlmResponseError", async () => {
    const tooMany = JSON.stringify({ ...VALID_TRENDS, ideas: [1, 2, 3, 4, 5, 6].map((n) => idea(n)) });
    const { client, create } = fakeClient(tooMany, tooMany);
    await expect(analyzeTrends(PROFILE, TRENDING, { client })).rejects.toBeInstanceOf(
      LlmResponseError,
    );
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("빈 trending이면 LLM을 호출하지 않고 빈 결과를 반환한다", async () => {
    const { client, create } = fakeClient();
    await expect(analyzeTrends(PROFILE, [], { client })).resolves.toEqual({ reasons: [], ideas: [] });
    expect(create).not.toHaveBeenCalled();
  });

  it("빈 trending이면 키가 없어도 클라이언트를 만들지 않는다", async () => {
    vi.stubEnv("NVIDIA_API_KEY", undefined);
    await expect(analyzeTrends(PROFILE, [])).resolves.toEqual({ reasons: [], ideas: [] });
  });
});
