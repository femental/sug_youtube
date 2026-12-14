# 아키텍처

## 디렉토리 구조
```
src/
├── app/
│   ├── page.tsx              # 유일한 페이지 (Client Component, 상태 S0~S3)
│   ├── layout.tsx
│   └── api/
│       └── analyze/
│           ├── route.ts      # POST /api/analyze — 얇은 진입점 (HTTP 메서드만 export)
│           └── handler.ts    # runAnalysis(): 분석 순서 조율 + 에러→HTTP 매핑 (테스트 대상)
├── components/               # UI 컴포넌트 (ChannelForm, ChannelProfileCard, TrendingList, IdeaList 등)
├── types/
│   └── index.ts              # 공용 타입 (VideoStats, ChannelProfile, TrendingVideo, AnalysisResult …)
├── lib/                      # 순수 함수 (외부 호출 없음, 클라이언트에서도 import 가능)
│   ├── parse-channel-input.ts  # URL / @handle / UC… ID 파싱
│   ├── viral-score.ts          # 바이럴 점수 계산
│   ├── format.ts               # 숫자 한국식 축약 (1.2만, 82만, 1.3억)
│   └── errors.ts               # 타입화된 에러 클래스
└── services/                 # 외부 API 래퍼 (서버 전용)
    ├── youtube.ts            # YouTube Data API v3
    └── llm.ts                # NVIDIA API (OpenAI 호환)
```

루트: `.env.example`(커밋), `.env.local`(gitignore), `vitest.config.ts`. 테스트 파일은 대상 옆에 `*.test.ts`로 둔다.

## 패턴
- **페이지는 Client Component 하나**: 입력·로딩·에러·결과 상태를 `useState`로 관리하고 `/api/analyze`만 호출한다.
- **서버 로직은 route → handler → services → lib 단방향**: route.ts는 요청을 받아 handler에 넘기기만 하고, handler는 입력 검증·순서 조율·에러 매핑, services는 외부 호출만, lib는 계산만 한다. lib는 services를 import하지 않는다. `route.ts`에서는 HTTP 메서드와 route segment config 외에 아무것도 export하지 않는다 (Next.js 빌드 에러).
- **의존성 주입**: services 함수는 `fetch` / LLM 클라이언트를 인자(옵션)로 받을 수 있어야 한다. 기본값은 실제 구현, 테스트에서는 모킹.
- **타입화된 에러** (`lib/errors.ts`): services는 `ChannelNotFoundError`, `QuotaExceededError`, `MissingApiKeyError`, `LlmResponseError` 같은 에러 클래스를 던지고, handler가 이를 HTTP 상태 코드로 매핑한다 (404 / 429 / 500 / 502).
- **LLM 출력 검증**: 프롬프트로 JSON만 출력하게 지시 → 응답에서 JSON 추출(```json 펜스 제거) → zod `safeParse` → 실패 시 검증 에러를 붙여 1회 재시도 → 그래도 실패하면 `LlmResponseError`.

## 데이터 흐름
```
사용자 입력 (page.tsx)
  └─ 클라이언트 형식 검사 (lib/parse-channel-input)
  └─ POST /api/analyze { channel: string }
       1. parseChannelInput → youtube.resolveChannel
            channels.list (forHandle 또는 id) → 채널 정보 + uploads playlist ID      [1 unit]
       2. youtube.getRecentVideos(uploadsPlaylistId, 30)
            playlistItems.list → videos.list (snippet, statistics, contentDetails)  [2 units]
       3. llm.profileChannel(channel, videos)
            → ChannelProfile { topics, format, audience, keywords[3], summary }
       4. youtube.searchTrending(keywords, { publishedAfter: now-7d, regionCode: "KR",
                                             relevanceLanguage: "ko", maxResults: 50 })
            search.list × 3 (order=viewCount, type=video)                           [300 units]
            → videos.list (통계·길이) + channels.list (구독자 수)     [50개당 1 unit씩]
            → 중복 제거, 내 채널 제외
            → 길이로 숏(0초 초과 180초 이하)·롱 분리, 그룹마다 viralScore 계산·상위 10개
       5. llm.analyzeTrends(profile, [...롱 top10, ...숏 top10])
            → { reasons: {videoId, reason}[],
                ideas: {title, description, format: "short"|"long", referenceVideoIds}[] }
       → trending: { long: TrendingVideo[], short: TrendingVideo[] }
       → AnalysisResult JSON 응답
  └─ 결과 렌더 (S3) 또는 에러 렌더 (S2)
```
요청 1회당 YouTube 쿼터 약 305 units (일일 기본 한도 10,000 → 하루 약 30회 분석).

## 바이럴 점수 (lib/viral-score.ts)
입력: 조회수, 좋아요 수, 댓글 수, 게시 시각, 채널 구독자 수, 현재 시각.
- `viewsPerHour` = 조회수 / max(게시 후 경과 시간(h), 1)
- `engagementRate` = (좋아요 + 댓글) / max(조회수, 1)
- `outlierRatio` = 조회수 / max(구독자 수, 1) — 구독자 비공개(0)면 이 항목은 중립값 처리
- `viralScore` = 위 세 지표를 후보 집합 안에서 정규화해 가중합 (viewsPerHour 0.5, outlierRatio 0.3, engagementRate 0.2) → 0~100
- 순수 함수여야 한다: 현재 시각은 인자로 받는다 (테스트 재현성).

## 상태 관리
- 서버: 상태 없음. DB·캐시 없이 요청마다 새로 계산.
- 클라이언트: `page.tsx`의 `useState` — `status: "idle" | "loading" | "error" | "success"`, `result`, `error`. 전역 상태 라이브러리 사용 안 함.
