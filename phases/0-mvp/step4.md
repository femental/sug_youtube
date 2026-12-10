# Step 4: api-route

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/PRD.md` (유저 플로우, 에러별 문구 표)
- `/docs/ARCHITECTURE.md` (패턴, 데이터 흐름 전체)
- `/docs/ADR.md` (ADR-004)
- `/src/types/index.ts`
- `/src/lib/errors.ts`, `/src/lib/parse-channel-input.ts`, `/src/lib/viral-score.ts`
- `/src/services/youtube.ts`
- `/src/services/llm.ts`

이전 step에서 만들어진 코드를 꼼꼼히 읽고, 설계 의도를 이해한 뒤 작업하라.

## 작업

`POST /api/analyze`를 만든다. 순서 조율 로직은 테스트 가능한 `handler.ts`에, `route.ts`는 얇게.

### 1. `src/app/api/analyze/handler.ts`

```ts
export interface AnalyzeDeps {
  resolveChannel: typeof youtube.resolveChannel;
  getRecentVideos: typeof youtube.getRecentVideos;
  searchTrending: typeof youtube.searchTrending;
  profileChannel: typeof llm.profileChannel;
  analyzeTrends: typeof llm.analyzeTrends;
  now: () => Date;
}
export const defaultDeps: AnalyzeDeps;   // 실제 services + () => new Date()

export async function runAnalysis(body: unknown, deps?: AnalyzeDeps):
  Promise<{ status: number; body: AnalysisResult | ApiErrorBody }>
```

순서 (docs/ARCHITECTURE.md 데이터 흐름과 동일):
1. zod로 `body`가 `{ channel: string }`인지 검증 → `parseChannelInput` → 실패 시 `InvalidInputError`.
2. `resolveChannel` → `getRecentVideos(uploadsPlaylistId, 30)`.
3. `profileChannel(channel, videos)`.
4. `searchTrending(profile.keywords, { excludeChannelId: channel.id, now })` → `rankByViralScore(candidates, now, 10)`.
5. `analyzeTrends(profile, top10)` → `reasons`를 `videoId`로 매칭해 각 `TrendingVideo.reason`에 채운다 (없으면 `null`).
6. `{ channel, profile, trending, ideas, generatedAt: now.toISOString() }`, status 200.

- 내 채널의 최근 영상이 0개여도 진행한다 (LLM은 채널 제목만으로 프로필을 만든다).
- 트렌드가 0개면 `trending: []`, `ideas: []`로 200 (analyzeTrends가 빈 배열을 처리한다).
- `now`는 요청 시작 시 한 번만 구해 모든 단계에 같은 값을 쓴다.

에러 매핑:
- `AppError` 하위 클래스 → 그 `status`, `{ error: { code, message } }`.
- 그 외 예외 → 500, `{ error: { code: "INTERNAL_ERROR", message: "알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요." } }`. 원래 에러는 `console.error`로 서버 로그에만 남긴다.

### 2. `src/app/api/analyze/route.ts`

```ts
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request): Promise<Response>
```
- JSON 파싱 실패 시 `runAnalysis`에 `null`을 넘겨 400이 나오게 한다.
- `runAnalysis(body)` 결과를 `Response.json(body, { status })`로 반환.
- **`POST`, `runtime`, `maxDuration` 외에는 아무것도 export하지 마라** (Next.js가 빌드 시 거부한다).

### 3. 테스트 (`src/app/api/analyze/handler.test.ts`)
모든 deps를 `vi.fn()`으로 주입한다.
- 정상 흐름: 각 단계에 올바른 인자가 넘어가는지 (`getRecentVideos(…, 30)`, `searchTrending`의 `excludeChannelId`·`now`), reason 매칭, 결과가 viralScore 내림차순 최대 10개, `generatedAt`
- 잘못된 body(`null`, `{}`, `{ channel: 1 }`, 지원하지 않는 형식) → 400 `INVALID_INPUT`, services 미호출
- `ChannelNotFoundError` → 404, `QuotaExceededError` → 429, `MissingApiKeyError` → 500 `MISSING_API_KEY`, `LlmResponseError` → 502
- 일반 `Error` → 500 `INTERNAL_ERROR`, 응답에 원래 메시지·스택이 포함되지 않음
- 트렌드 0개 → 200, `trending: []`, `ideas: []`

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - route.ts → handler.ts → services → lib 단방향인가? (lib가 services를 import하지 않는가)
   - `route.ts`가 `POST`, `runtime`, `maxDuration`만 export하는가?
   - 응답 에러 문구가 docs/PRD.md 에러 표와 일치하는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (엔드포인트, 요청/응답 형태, 상태 코드 매핑 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 실제 YouTube/NVIDIA API를 호출하지 마라 (dev 서버로 수동 호출하는 것 포함). 이유: 키가 없고 쿼터·비용이 든다.
- 엔드포인트를 여러 개로 나누지 마라. 이유: ADR-004는 단일 엔드포인트다.
- handler에서 `fetch`를 직접 쓰거나 바이럴 점수를 직접 계산하지 마라. 이유: services/lib의 역할이다.
- 500 응답에 스택 트레이스나 내부 에러 메시지를 넣지 마라. 이유: 내부 정보 노출.
- 캐시·DB를 추가하지 마라. 이유: ADR-003.
- 기존 테스트를 깨뜨리지 마라.
