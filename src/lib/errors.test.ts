import { describe, expect, it } from "vitest";
import {
  AppError,
  ChannelNotFoundError,
  InvalidInputError,
  LlmResponseError,
  MissingApiKeyError,
  QuotaExceededError,
  UpstreamError,
} from "./errors";

describe("errors", () => {
  const cases = [
    {
      name: "InvalidInputError",
      make: () => new InvalidInputError(),
      Cls: InvalidInputError,
      code: "INVALID_INPUT",
      status: 400,
      message: "채널 주소, @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.",
    },
    {
      name: "ChannelNotFoundError",
      make: () => new ChannelNotFoundError(),
      Cls: ChannelNotFoundError,
      code: "CHANNEL_NOT_FOUND",
      status: 404,
      message: "채널을 찾을 수 없어요. 주소를 다시 확인해 주세요.",
    },
    {
      name: "MissingApiKeyError",
      make: () => new MissingApiKeyError("YOUTUBE_API_KEY"),
      Cls: MissingApiKeyError,
      code: "MISSING_API_KEY",
      status: 500,
      message: "서버에 API 키가 설정되지 않았어요. `.env.local`을 확인해 주세요.",
    },
    {
      name: "QuotaExceededError",
      make: () => new QuotaExceededError(),
      Cls: QuotaExceededError,
      code: "QUOTA_EXCEEDED",
      status: 429,
      message: "오늘 YouTube API 사용량을 다 썼어요. 내일 다시 시도해 주세요.",
    },
    {
      name: "LlmResponseError",
      make: () => new LlmResponseError(),
      Cls: LlmResponseError,
      code: "LLM_FAILED",
      status: 502,
      message: "분석 결과를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
    },
    {
      name: "UpstreamError",
      make: () => new UpstreamError(),
      Cls: UpstreamError,
      code: "UPSTREAM_ERROR",
      status: 502,
      message: "YouTube에서 데이터를 가져오지 못했어요. 잠시 후 다시 시도해 주세요.",
    },
  ] as const;

  for (const c of cases) {
    describe(c.name, () => {
      it("has the expected code and status", () => {
        const err = c.make();
        expect(err.code).toBe(c.code);
        expect(err.status).toBe(c.status);
      });

      it("uses the PRD user-facing message by default", () => {
        expect(c.make().message).toBe(c.message);
      });

      it("is instanceof its own class, AppError and Error", () => {
        const err = c.make();
        expect(err).toBeInstanceOf(c.Cls);
        expect(err).toBeInstanceOf(AppError);
        expect(err).toBeInstanceOf(Error);
      });

      it("sets name to the class name", () => {
        expect(c.make().name).toBe(c.name);
      });
    });
  }

  it("MissingApiKeyError remembers which env var is missing", () => {
    expect(new MissingApiKeyError("NVIDIA_API_KEY").envName).toBe("NVIDIA_API_KEY");
  });

  it("allows overriding the message", () => {
    expect(new UpstreamError("custom").message).toBe("custom");
  });

  it("subclasses are not instances of each other", () => {
    expect(new LlmResponseError()).not.toBeInstanceOf(UpstreamError);
  });
});
