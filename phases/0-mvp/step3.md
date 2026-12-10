# Step 3: llm-service

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md` (LLM 관련 규칙, 환경변수)
- `/docs/PRD.md` (핵심 기능 1·3)
- `/docs/ARCHITECTURE.md` (패턴 — LLM 출력 검증, 데이터 흐름 3·5단계)
- `/docs/ADR.md` (ADR-002)
- `/src/types/index.ts`
- `/src/lib/errors.ts`

이전 step에서 만들어진 코드를 꼼꼼히 읽고, 설계 의도를 이해한 뒤 작업하라.

## 작업

`src/services/llm.ts`에 NVIDIA API(OpenAI 호환) 래퍼를 TDD로 만든다. `openai` npm 패키지를 `baseURL`만 바꿔 쓴다.

### 시그니처

```ts
import type OpenAI from "openai";

export const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";
export const DEFAULT_NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";

export type ChatClient = Pick<OpenAI, "chat">;
export interface LlmDeps { client?: ChatClient; model?: string; }

export function getModel(): string                       // process.env.NVIDIA_MODEL || DEFAULT_NVIDIA_MODEL
export function createNvidiaClient(): ChatClient          // NVIDIA_API_KEY 없으면 MissingApiKeyError("NVIDIA_API_KEY"), timeout 60초
export function extractJson(text: string): unknown        // 순수 함수, 테스트 대상

export async function profileChannel(channel: ChannelInfo, videos: VideoStats[], deps?: LlmDeps): Promise<ChannelProfile>
export async function analyzeTrends(
  profile: ChannelProfile, trending: TrendingVideo[], deps?: LlmDeps,
): Promise<{ reasons: { videoId: string; reason: string }[]; ideas: ContentIdea[] }>
```

### 핵심 규칙
- **모델 ID는 `getModel()` 한 곳에서만** 결정한다. 다른 곳에 모델 문자열을 쓰지 마라.
- 클라이언트·환경변수는 **호출 시점**에 만든다/읽는다 (`deps.client`가 없을 때만 `createNvidiaClient()`).
- 호출: `client.chat.completions.create({ model, messages, temperature: 0.4, max_tokens: 2048 })`. `response_format`은 쓰지 않는다 (모델마다 지원이 달라 400이 날 수 있다).
- **출력 검증 파이프라인** (두 함수 공통 헬퍼로 묶어라):
  1. 시스템 프롬프트: 한국어로 답하고, 설명 없이 지정한 JSON 스키마의 JSON 객체 하나만 출력하라고 지시. 스키마 예시를 프롬프트에 포함.
  2. `extractJson`: `<think>…</think>` 블록 제거 → ```` ```json ```` 펜스 안쪽 우선 → 없으면 첫 `{`부터 짝이 맞는 마지막 `}`까지 → `JSON.parse`. 실패하면 throw.
  3. zod `safeParse`.
  4. 2·3 중 하나라도 실패하면, 이전 응답과 실패 이유를 대화에 덧붙여 **딱 1회** 재시도. 그래도 실패하면 `LlmResponseError`.
  5. API 호출 자체가 실패(네트워크·4xx·5xx)하면 `LlmResponseError` (원인은 `cause`에).
- **profileChannel**
  - 입력: 채널 제목 + 영상별 `제목 / 태그 / 설명 앞 200자 / 조회수`. (설명을 자르는 것은 프롬프트 크기 관리 목적이다.)
  - zod 스키마: `summary`(1~2문장), `topics`(1~5개), `format`, `audience`, `keywords`(**정확히 3개**, 각각 YouTube 검색어로 쓸 짧은 한국어 구).
- **analyzeTrends**
  - 입력: 채널 프로필 + Top 영상별 `videoId / 제목 / 채널명 / 조회수 / 시간당 조회수 / 구독자 대비 배수 / 태그`.
  - zod 스키마: `reasons: { videoId, reason }[]` (reason은 한 문장), `ideas: { title, description, referenceVideoIds }[]` (**3~5개**).
  - 검증 후 후처리: 입력에 없는 `videoId`의 reason은 버리고, `referenceVideoIds`에서 입력에 없는 ID를 제거한다.
  - `trending`이 빈 배열이면 LLM을 호출하지 말고 `{ reasons: [], ideas: [] }`를 반환한다.

### 테스트 (`src/services/llm.test.ts`)
가짜 `client`(`chat.completions.create`를 `vi.fn()`으로)를 주입한다.
- `extractJson`: 순수 JSON, 펜스 포함, 앞뒤 잡담 포함, `<think>` 포함, 깨진 JSON → throw
- 정상 응답 → 파싱 결과 반환, 요청에 `getModel()` 모델이 쓰였는지
- `NVIDIA_MODEL` env 설정 시 그 값 사용 (테스트 후 env 원복)
- 첫 응답 깨짐 → 재시도 1회 후 성공, 재시도도 실패 → `LlmResponseError`, 호출 횟수 정확히 2
- keywords가 2개인 응답 → 재시도 경로
- 알 수 없는 videoId 필터링, 빈 trending → 클라이언트 미호출
- `NVIDIA_API_KEY` 없이 `createNvidiaClient()` → `MissingApiKeyError`

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 외부 호출이 `src/services/llm.ts` 안에만 있는가?
   - 모델 ID 문자열이 `getModel()`/`DEFAULT_NVIDIA_MODEL` 외에 없는가? (`grep -rn "llama" src` 로 확인)
   - 모든 LLM 출력이 zod 검증을 거치는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (export 함수 시그니처, 재시도 정책 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 실제 NVIDIA API를 호출하지 마라. 이유: 키가 없고 비용이 든다.
- `@anthropic-ai/sdk`, `langchain` 등 다른 LLM SDK를 추가하지 마라. 이유: ADR-002는 NVIDIA + `openai` 패키지다.
- 재시도를 2회 이상 하지 마라. 이유: 응답 시간이 PRD의 20~40초를 넘는다.
- zod 검증 없이 LLM 출력을 반환하지 마라. 이유: CLAUDE.md 규칙, UI가 깨진다.
- 프롬프트나 응답 원문에 API 키를 넣거나 로그로 찍지 마라. 이유: 키 유출.
- 기존 테스트를 깨뜨리지 마라.
