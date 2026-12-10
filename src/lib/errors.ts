import type { ErrorCode } from "@/types";

/** 사용자에게 그대로 노출되는 메시지를 가진 앱 공통 에러. handler가 status로 HTTP 응답을 만든다. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, status: number, message: string) {
    super(message);
    // TS target(ES2017)과 무관하게 instanceof가 동작하도록 프로토타입을 고정한다.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
  }
}

export class InvalidInputError extends AppError {
  constructor(message = "채널 주소, @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.") {
    super("INVALID_INPUT", 400, message);
  }
}

export class ChannelNotFoundError extends AppError {
  constructor(message = "채널을 찾을 수 없어요. 주소를 다시 확인해 주세요.") {
    super("CHANNEL_NOT_FOUND", 404, message);
  }
}

export class MissingApiKeyError extends AppError {
  readonly envName: string;

  constructor(
    envName: string,
    message = "서버에 API 키가 설정되지 않았어요. `.env.local`을 확인해 주세요.",
  ) {
    super("MISSING_API_KEY", 500, message);
    this.envName = envName;
  }
}

export class QuotaExceededError extends AppError {
  constructor(message = "오늘 YouTube API 사용량을 다 썼어요. 내일 다시 시도해 주세요.") {
    super("QUOTA_EXCEEDED", 429, message);
  }
}

export class LlmResponseError extends AppError {
  constructor(message = "분석 결과를 만들지 못했어요. 잠시 후 다시 시도해 주세요.") {
    super("LLM_FAILED", 502, message);
  }
}

export class UpstreamError extends AppError {
  constructor(message = "YouTube에서 데이터를 가져오지 못했어요. 잠시 후 다시 시도해 주세요.") {
    super("UPSTREAM_ERROR", 502, message);
  }
}
