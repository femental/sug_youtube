# Step 1: core-lib

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/PRD.md` (에러별 문구 표)
- `/docs/ARCHITECTURE.md` (디렉토리 구조, 바이럴 점수 절)
- `/docs/ADR.md`
- `/package.json`, `/vitest.config.ts`, `/tsconfig.json` (Step 0 산출물)

이전 step에서 만들어진 코드를 꼼꼼히 읽고, 설계 의도를 이해한 뒤 작업하라.

## 작업

공용 타입과 순수 함수(외부 호출 없음)를 TDD로 만든다. **테스트를 먼저 작성하고** 실패를 확인한 뒤 구현한다. Step 0의 `src/lib/sanity.test.ts`는 삭제한다.

### 1. `src/types/index.ts`
아래 타입을 export한다 (필드 추가는 가능, 제거·이름 변경 금지 — 이후 step이 이 이름을 쓴다):

```ts
export type ChannelInput =
  | { kind: "handle"; value: string }   // "@" 없이 저장
  | { kind: "id"; value: string };      // "UC..."

export interface ChannelInfo {
  id: string; title: string; handle: string | null;
  subscriberCount: number | null;       // 비공개면 null
  uploadsPlaylistId: string; thumbnailUrl: string;
}

export interface VideoStats {
  id: string; title: string; description: string; tags: string[];
  channelId: string; channelTitle: string;
  publishedAt: string;                  // ISO 8601
  thumbnailUrl: string;
  viewCount: number; likeCount: number; commentCount: number;  // 비공개면 0
}

export interface ChannelProfile {
  summary: string; topics: string[]; format: string; audience: string;
  keywords: string[];                   // 정확히 3개
}

export interface ViralMetrics {
  viewsPerHour: number; engagementRate: number;
  outlierRatio: number | null;          // 구독자 수를 모르면 null
  viralScore: number;                   // 0~100 정수
}

export interface TrendCandidate extends VideoStats { channelSubscriberCount: number | null; }
export interface TrendingVideo extends TrendCandidate { metrics: ViralMetrics; reason: string | null; }

export interface ContentIdea { title: string; description: string; referenceVideoIds: string[]; }

export interface AnalysisResult {
  channel: ChannelInfo; profile: ChannelProfile;
  trending: TrendingVideo[]; ideas: ContentIdea[];
  generatedAt: string;
}

export type ErrorCode =
  | "INVALID_INPUT" | "CHANNEL_NOT_FOUND" | "MISSING_API_KEY"
  | "QUOTA_EXCEEDED" | "LLM_FAILED" | "UPSTREAM_ERROR" | "INTERNAL_ERROR";

export interface ApiErrorBody { error: { code: ErrorCode; message: string } }
```

### 2. `src/lib/errors.ts`
`AppError extends Error` (필드 `code: ErrorCode`, `status: number`)와 하위 클래스:
`InvalidInputError`(400), `ChannelNotFoundError`(404), `MissingApiKeyError(envName: string)`(500), `QuotaExceededError`(429), `LlmResponseError`(502), `UpstreamError`(502).
- 각 클래스의 `message`는 docs/PRD.md "에러별 문구" 표의 한국어 문구를 기본값으로 쓴다 (사용자에게 그대로 노출된다).
- `instanceof`가 정상 동작하도록 한다 (`Object.setPrototypeOf` 또는 TS target 확인).

### 3. `src/lib/parse-channel-input.ts`
```ts
export function parseChannelInput(raw: string): ChannelInput | null
```
- 앞뒤 공백 제거 후 판별. 지원 형식:
  - `@handle` → `{ kind: "handle", value: "handle" }`
  - `https://www.youtube.com/@handle`, `youtube.com/@handle/videos`, `m.youtube.com/@handle?x=1` → handle (URL 인코딩된 한글 핸들은 decode)
  - `UC` + 22자(`[A-Za-z0-9_-]`) → id
  - `https://www.youtube.com/channel/UC...` → id
- 핸들 허용 문자: 유니코드 문자·숫자·`_`·`-`·`.` (한글 핸들 허용), 길이 3~30.
- 그 외(`/c/name`, `/user/name`, 영상 URL, 빈 문자열, `@` 없는 단어)는 `null`.
- 클라이언트에서도 import하므로 Node 전용 API를 쓰지 마라.

### 4. `src/lib/viral-score.ts`
```ts
export function computeMetrics(c: TrendCandidate, now: Date): Omit<ViralMetrics, "viralScore">
export function rankByViralScore(candidates: TrendCandidate[], now: Date, limit?: number): TrendingVideo[]  // limit 기본 10
```
- 공식은 docs/ARCHITECTURE.md "바이럴 점수" 절을 따른다: `viewsPerHour = views / max(경과시간h, 1)`, `engagementRate = (likes + comments) / max(views, 1)`, `outlierRatio = views / subscribers` (구독자 null 또는 0이면 null).
- `viralScore`: 후보 집합 안에서 각 지표를 0~1로 정규화해 가중합(viewsPerHour 0.5, outlierRatio 0.3, engagementRate 0.2) × 100, 정수 반올림. 분포가 치우치므로 viewsPerHour·outlierRatio는 log 스케일 후 정규화해도 된다. `outlierRatio`가 null이면 해당 항목은 0.5로 둔다. 후보가 1개거나 모든 값이 같으면 해당 항목 정규화 값은 1로 둔다 (0 나눗셈 금지).
- 정렬: viralScore 내림차순, 동점이면 viewCount 내림차순. 결과의 `reason`은 `null`.
- 순수 함수: `Date.now()`를 쓰지 말고 `now` 인자만 쓴다. 입력 배열을 변경하지 마라.

### 5. `src/lib/format.ts`
```ts
export function formatKoreanCount(n: number): string   // 950 → "950", 12345 → "1.2만", 820000 → "82만", 130000000 → "1.3억"
```
- 만 단위 미만은 천 단위 콤마 없이 정수 그대로. 소수점은 한 자리, `.0`은 생략.

### 6. 테스트 (각 파일 옆 `*.test.ts`)
- parse-channel-input: 위 지원 형식 각각, 한글 핸들(인코딩/비인코딩), 거부 케이스 최소 5개.
- viral-score: 경과 1시간 미만 처리, 조회수 0, 구독자 null/0, 후보 1개, 정렬·동점 규칙, limit, 입력 불변.
- format: 경계값(9999, 10000, 99999999, 100000000), `.0` 생략.
- errors: 각 클래스의 `code`·`status`·`instanceof AppError`.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - ARCHITECTURE.md 디렉토리 구조(`src/types`, `src/lib`)를 따르는가?
   - `src/lib`의 어떤 파일도 `src/services`나 외부 네트워크를 쓰지 않는가?
   - CLAUDE.md CRITICAL 규칙(TDD 포함)을 위반하지 않았는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (생성한 파일과 export 함수 이름 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- `src/services/`, `src/app/api/`, `src/components/`를 만들지 마라. 이유: 이후 step의 범위다.
- 타입 이름·필드 이름을 위 명세와 다르게 짓지 마라. 이유: Step 2~5가 이 이름을 전제로 작성되어 있다.
- 바이럴 점수 계산에서 `Date.now()`나 `new Date()`를 쓰지 마라. 이유: 테스트 재현성이 깨진다.
- 외부 라이브러리를 추가하지 마라. 이유: 순수 TS로 충분하다.
- 기존 테스트를 깨뜨리지 마라.
