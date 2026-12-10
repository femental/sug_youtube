# Step 2: youtube-service

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/ARCHITECTURE.md` (데이터 흐름 1·2·4단계, 쿼터 표기)
- `/docs/ADR.md` (ADR-003, ADR-005)
- `/src/types/index.ts`
- `/src/lib/errors.ts`
- `/src/lib/parse-channel-input.ts`

이전 step에서 만들어진 코드를 꼼꼼히 읽고, 설계 의도를 이해한 뒤 작업하라.

## 작업

`src/services/youtube.ts`에 YouTube Data API v3 래퍼를 TDD로 만든다. 공식 SDK(`googleapis`)는 쓰지 않고 `fetch`로 REST(`https://www.googleapis.com/youtube/v3/...`)를 호출한다.

### 시그니처

```ts
export interface YoutubeDeps {
  apiKey?: string;          // 기본: 호출 시점의 process.env.YOUTUBE_API_KEY
  fetchFn?: typeof fetch;   // 기본: 전역 fetch
}

export async function resolveChannel(input: ChannelInput, deps?: YoutubeDeps): Promise<ChannelInfo>
export async function getRecentVideos(uploadsPlaylistId: string, limit: number, deps?: YoutubeDeps): Promise<VideoStats[]>
export async function searchTrending(
  keywords: string[],
  opts: { excludeChannelId: string; now: Date; days?: number; perKeyword?: number },  // days 기본 7, perKeyword 기본 15
  deps?: YoutubeDeps,
): Promise<TrendCandidate[]>
```

### 동작

- **resolveChannel**: `channels.list?part=snippet,statistics,contentDetails` + `forHandle=@<handle>` 또는 `id=<UC…>`. `items`가 비면 `ChannelNotFoundError`. `statistics.hiddenSubscriberCount`가 true면 `subscriberCount: null`. `uploadsPlaylistId`는 `contentDetails.relatedPlaylists.uploads`.
- **getRecentVideos**: `playlistItems.list?part=contentDetails&maxResults=<limit, 최대 50>` → 영상 ID 목록 → `videos.list?part=snippet,statistics&id=<콤마 구분>`. 결과는 `publishedAt` 내림차순. 숫자 문자열은 number로 변환, 없는 통계는 0, 없는 태그는 `[]`.
- **searchTrending**: 키워드마다 `search.list?part=snippet&type=video&order=viewCount&regionCode=KR&relevanceLanguage=ko&maxResults=<perKeyword>&publishedAfter=<now - days 의 ISO>&q=<keyword>`.
  - 영상 ID 중복 제거, `excludeChannelId` 채널 영상 제외.
  - `videos.list`로 통계를, `channels.list?part=statistics&id=...`로 구독자 수를 가져와 `TrendCandidate[]`로 반환 (정렬·점수 계산은 하지 않는다 — handler가 `rankByViralScore`를 호출한다).
  - `videos.list`·`channels.list`의 `id`는 50개씩 나눠 요청한다.
- **공통**
  - API 키는 **함수 호출 시점**에 확인한다. 없거나 빈 문자열이면 `MissingApiKeyError("YOUTUBE_API_KEY")`.
  - 응답 403이고 `error.errors[0].reason`이 `quotaExceeded` 또는 `dailyLimitExceeded`면 `QuotaExceededError`.
  - 그 외 non-2xx나 네트워크 실패는 `UpstreamError` (원인 메시지는 서버 로그용 `cause`에 담고, 사용자 메시지는 기본 문구 유지).
  - 썸네일은 `thumbnails.medium.url` → `high` → `default` 순으로 있는 것을 쓴다.
  - URL은 `URLSearchParams`로 만든다 (키워드 인코딩, 키 노출 방지 위해 URL을 로그에 찍지 마라).

### 테스트 (`src/services/youtube.test.ts`)
`fetchFn`에 가짜 함수를 주입해 실제 네트워크 없이 검증한다. 응답 JSON 픽스처는 테스트 파일 안이나 `src/services/__fixtures__/`에 둔다.
- handle/id 각각의 요청 쿼리 파라미터 검증, 채널 없음 → `ChannelNotFoundError`, 구독자 비공개 → null
- 키 없음 → `MissingApiKeyError`, 403 quotaExceeded → `QuotaExceededError`, 500 → `UpstreamError`
- searchTrending: `publishedAfter`가 `now - 7일`인지, 키워드 수만큼만 `search.list`를 호출하는지, 중복 제거·내 채널 제외, 51개 이상 ID일 때 배치 분할

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 외부 호출이 `src/services/youtube.ts` 안에만 있는가?
   - `process.env`를 모듈 최상단이 아니라 함수 안에서 읽는가?
   - 테스트가 실제 네트워크를 호출하지 않는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (export 함수 시그니처와 던지는 에러 종류 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 실제 YouTube API를 호출하지 마라 (테스트·검증 모두). 이유: 키가 없고, 쿼터를 소모한다.
- `googleapis` 같은 SDK를 추가하지 마라. 이유: 의존성 최소화(ADR 철학), REST 몇 개면 충분하다.
- `search.list`를 키워드 수보다 많이 호출하지 마라 (페이지네이션 금지). 이유: 1회당 100 units로 쿼터의 대부분을 차지한다.
- 이 파일에서 바이럴 점수를 계산하거나 정렬하지 마라. 이유: 계산은 `src/lib/viral-score.ts`의 역할이다.
- `src/types/index.ts`의 기존 타입을 바꾸지 마라. 필요하면 필드를 추가만 하라. 이유: 다른 step이 의존한다.
- 기존 테스트를 깨뜨리지 마라.
