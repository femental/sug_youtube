# Step 5: ui

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/PRD.md` (유저 저니, 유저 플로우 S0~S3, 에러별 문구, 결과 화면 구성)
- `/docs/UI_GUIDE.md` (색상, 컴포넌트 클래스, 안티패턴 — 반드시 따를 것)
- `/docs/ARCHITECTURE.md` (상태 관리)
- `/src/types/index.ts`
- `/src/lib/parse-channel-input.ts`, `/src/lib/format.ts`
- `/src/app/api/analyze/route.ts`, `/src/app/api/analyze/handler.ts` (응답 형태)
- `/src/app/layout.tsx`, `/src/app/page.tsx`, `/src/app/globals.css`, `/next.config.*` (Step 0 산출물)

이전 step에서 만들어진 코드를 꼼꼼히 읽고, 설계 의도를 이해한 뒤 작업하라.

## 작업

한 페이지(`/`) UI를 만든다. docs/PRD.md의 유저 플로우(S0 초기 → S1 로딩 → S2 에러 / S3 결과)를 그대로 구현한다.

### 1. `src/app/page.tsx` (`"use client"`)
- 상태: `status: "idle" | "loading" | "error" | "success"`, `result: AnalysisResult | null`, `error: string | null`, 입력값.
- 제출 시 `parseChannelInput`으로 먼저 검사 → `null`이면 입력창 아래 에러 문구(PRD 표의 입력 형식 오류 문구)를 보여주고 요청하지 않는다.
- 통과하면 `fetch("/api/analyze", { method: "POST", body: JSON.stringify({ channel }) })`. 응답이 `ApiErrorBody`면 `error.message`를 그대로 보여준다. 네트워크 실패는 "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."
- 로딩 중에는 버튼 비활성화(중복 제출 방지) + 스피너 + "분석 중이에요. 보통 20~40초 걸려요."
- 결과 화면에서도 헤더의 입력창을 유지해, 다른 채널을 바로 다시 분석할 수 있게 한다.

### 2. `src/components/`
```ts
ChannelForm({ value, onChange, onSubmit, loading, inputError }: …)
ChannelProfileCard({ channel, profile }: { channel: ChannelInfo; profile: ChannelProfile })
TrendingList({ videos }: { videos: TrendingVideo[] })
IdeaList({ ideas, videos }: { ideas: ContentIdea[]; videos: TrendingVideo[] })   // referenceVideoIds → "#순번" 표시
ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void })
```
- **ChannelProfileCard** (섹션 ①): 채널 썸네일·제목, summary, 주제, 포맷, 타깃, 키워드 3개를 키워드 태그 스타일로.
- **TrendingList** (섹션 ②): UI_GUIDE "트렌드 테이블" 명세. 순번, 썸네일(120×68), 제목·채널명·reason, 조회수, 시간당 조회수(`formatKoreanCount`), 점수. 행 전체가 `https://www.youtube.com/watch?v=<id>` 새 탭 링크. 0개면 PRD의 빈 상태 문구.
- **IdeaList** (섹션 ③): 제목, 설명, 참고 영상 순번. 0개면 섹션을 숨기거나 빈 상태 문구.
- **ErrorPanel** (S2): 에러 문구 + Text 버튼 [다시 시도] (마지막 입력값으로 재요청).

### 3. 이미지
- 썸네일은 `next/image`를 쓰고 `next.config.*`의 `images.remotePatterns`에 `i.ytimg.com`, `yt3.ggpht.com`을 추가한다.

### 4. 스타일
- docs/UI_GUIDE.md의 색상·컴포넌트 클래스·레이아웃(max-w-5xl, 좌측 정렬, space-y-8)·타이포그래피를 그대로 쓴다.
- 결과 등장 fade-in(0.3s)과 스피너 회전 외에 애니메이션을 쓰지 않는다.

### 5. 테스트 (`src/app/page.test.tsx`, 상단에 `// @vitest-environment jsdom`)
`@testing-library/react` + `user-event`, 전역 `fetch`를 `vi.fn()`으로 대체. `next/image`는 필요하면 `vi.mock`으로 `<img>`로 바꾼다.
- 잘못된 입력 제출 → 형식 에러 문구, `fetch` 미호출
- 정상 입력 → 로딩 문구·버튼 비활성화 → 결과 렌더(채널 summary, 키워드 3개, 영상 제목, 아이디어 제목)
- 404 응답 → 응답의 message 표시 + [다시 시도] 클릭 시 재요청
- `trending: []` 응답 → 빈 상태 문구
- 영상 링크가 `target="_blank"`, `rel`에 `noopener` 포함

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
! grep -rn "from \"@/services" src/app/page.tsx src/components
! grep -rnE "backdrop-blur|bg-clip-text|indigo-|violet-|purple-" src
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 클라이언트 코드(`page.tsx`, `components/`)가 `src/services`를 import하지 않는가? (API 키 노출 방지)
   - docs/UI_GUIDE.md 안티패턴 표의 항목을 쓰지 않았는가?
   - 유저 플로우 S0~S3과 PRD 에러 문구가 모두 구현되었는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (컴포넌트 목록과 구현된 상태 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 클라이언트 컴포넌트에서 `src/services/*`를 import하거나 YouTube/NVIDIA를 직접 호출하지 마라. 이유: API 키 노출, CLAUDE.md CRITICAL 규칙.
- 상태 관리 라이브러리(zustand, redux, react-query 등)나 UI 라이브러리(shadcn, MUI 등), 아이콘 라이브러리를 추가하지 마라. 이유: ARCHITECTURE의 `useState` 방침, UI_GUIDE 아이콘 규칙.
- 페이지·라우트를 추가하지 마라. 이유: PRD는 한 페이지다.
- 가짜 진행률(단계별 체크리스트, 퍼센트 바)을 만들지 마라. 이유: ADR-004 — 서버가 진행 상황을 보내지 않으므로 거짓 정보가 된다.
- 실제 API를 호출하지 마라. 이유: 키가 없고 쿼터·비용이 든다.
- 기존 테스트를 깨뜨리지 마라.
