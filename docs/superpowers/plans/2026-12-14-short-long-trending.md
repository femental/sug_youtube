# 바이럴 영상 숏/롱 분리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ② 바이럴 영상을 롱/숏 탭으로 나눠, 각각 따로 점수를 매긴 상위 10개를 보여주고 ③ 아이디어에 숏/롱 표시를 붙인다.

**Architecture:** videos.list에 `contentDetails`를 추가해 길이를 받고, 순수 함수로 숏(0초 초과 180초 이하) 판별. handler가 후보를 숏/롱으로 나눠 `rankByViralScore`를 그룹별로 호출하고, 응답 `trending`을 `{ long, short }`로 바꾼다. LLM 아이디어에 `format` 필드를 추가해 zod로 검증.

**Tech Stack:** Next.js 15, TypeScript strict, Vitest + Testing Library, zod.

**Spec:** `docs/superpowers/specs/2026-12-14-short-long-trending-design.md`

## Global Constraints

- 숏 = `durationSeconds`가 0 초과 180 이하. 그 외(null·0 포함)는 롱.
- 그룹별 상위 10개 (`TRENDING_LIMIT = 10` 그대로, 그룹마다 적용).
- search.list 호출 수는 늘리지 않는다. videos.list part만 `snippet,statistics,contentDetails`.
- LLM 응답은 zod로 검증 (`format: z.enum(["short", "long"])`).
- 탭 라벨 `롱 영상 N` / `숏 영상 N`, 기본 탭 롱.
- TDD, conventional commits(본문 끝 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`), 테스트에서 네트워크 금지.

## Review Focus

1. 길이를 모르는 영상(라이브·예정, `P0D`, contentDetails 누락) → 롱으로 분류, 길이 칸 `—`. (Task 1, 2)
2. 일·시간 단위 길이(`P1DT2H3M4S`, `PT1H`) → 정확한 초. (Task 1)
3. 경계값 180초 → 숏, 181초 → 롱. (Task 1)
4. 한쪽 그룹만 비어 있을 때 → 그 탭만 빈 안내, 다른 탭 정상, 둘 다 비면 기존 빈 문구. (Task 4)
5. LLM이 `format`을 빠뜨리거나 잘못된 값 → 기존 1회 재시도 후 LLM_FAILED. (Task 3)

---

### Task 1: 길이 파싱·판별·표시 순수 함수

**Files:**
- Create: `src/lib/duration.ts`, `src/lib/duration.test.ts`

**Interfaces:**
- Produces: `parseIsoDuration(iso: string | undefined): number | null`, `isShort(durationSeconds: number | null): boolean`, `formatDuration(durationSeconds: number | null): string`, `SHORT_MAX_SECONDS = 180`

- [ ] **Step 1: 실패하는 테스트**
  - `parseIsoDuration`: `"PT2M5S"`→125, `"PT1H"`→3600, `"P1DT2H3M4S"`→93784, `"PT45S"`→45, `"P0D"`→0, `undefined`→null, `""`·`"garbage"`→null
  - `isShort`: 180→true, 181→false, 1→true, 0→false, null→false
  - `formatDuration`: 125→`"2:05"`, 45→`"0:45"`, 3725→`"1:02:05"`, 0→`"—"`, null→`"—"`
- [ ] **Step 2:** `npx vitest run src/lib/duration.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3:** 구현. 정규식 `^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$`, 매치 실패 또는 `"P"`/`"PT"`만 있으면 null.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** 커밋 `feat(trending): 영상 길이 파싱·숏 판별 함수`

### Task 2: 영상 길이 수집

**Files:**
- Modify: `src/types/index.ts`, `src/services/youtube.ts`, `src/services/youtube.test.ts`
- Modify (fixture에 필드 추가만): `src/lib/viral-score.test.ts`, `src/app/api/analyze/handler.test.ts`, `src/services/llm.test.ts`, `src/app/page.test.tsx`

**Interfaces:**
- Consumes: `parseIsoDuration`
- Produces: `VideoStats.durationSeconds: number | null`

- [ ] **Step 1: 실패하는 테스트** (`youtube.test.ts`)
  - `videoItem`에 `duration` 옵션 추가 → `contentDetails: { duration }`
  - `searchTrending`: duration `"PT2M5S"` → 결과 `durationSeconds === 125`; contentDetails 없음 → `null`
  - videos.list `part` 기대값을 두 곳(searchTrending, getRecentVideos) 모두 `"snippet,statistics,contentDetails"`로 변경
- [ ] **Step 2:** `npx vitest run src/services/youtube.test.ts` → FAIL
- [ ] **Step 3:** `VideoResource`에 `contentDetails?: { duration?: string }`, `toVideoStats`에서 `durationSeconds: parseIsoDuration(item.contentDetails?.duration)`, 두 videos.list 호출 part 변경. 다른 테스트 fixture들에 `durationSeconds` 추가(viral-score·handler·llm은 `600`, page는 롱 `754`).
- [ ] **Step 4:** `npm run test` 전체 PASS, `npx tsc --noEmit` 통과
- [ ] **Step 5:** 커밋 `feat(trending): 영상 길이(contentDetails) 수집`

### Task 3: 아이디어 형식(format) — LLM

**Files:**
- Modify: `src/types/index.ts`, `src/services/llm.ts`, `src/services/llm.test.ts`, (fixture) `handler.test.ts`, `page.test.tsx`

**Interfaces:**
- Consumes: `isShort`, `formatDuration`
- Produces: `ContentIdea.format: "short" | "long"`; `analyzeTrends(profile, trending: TrendingVideo[])` 시그니처 그대로 (숏·롱 합친 목록을 받음)

- [ ] **Step 1: 실패하는 테스트** (`llm.test.ts`)
  - 아이디어에 `format: "short"`가 있으면 결과에 그대로 담긴다
  - 아이디어에 `format`이 없거나 `"medium"`이면 재시도 요청을 보내고, 두 번 다 실패하면 `LlmResponseError`
  - 프롬프트(user 메시지)에 숏 영상(durationSeconds 45)은 `형식: 숏 (0:45)`, 롱 영상(600)은 `형식: 롱 (10:00)` 줄이 포함된다
- [ ] **Step 2:** `npx vitest run src/services/llm.test.ts` → FAIL
- [ ] **Step 3:** 스키마에 `format: z.enum(["short", "long"])`, `TRENDS_SCHEMA_EXAMPLE`에 `"format": "short 또는 long (이 아이디어를 숏/롱 중 어떤 형식으로 만들지)"`, 영상 줄에 `형식: …` 추가. 기존 fixture의 아이디어에 `format` 추가.
- [ ] **Step 4:** `npm run test` PASS, `npx tsc --noEmit` 통과
- [ ] **Step 5:** 커밋 `feat(llm): 아이디어에 숏/롱 형식 추가`

### Task 4: handler 숏/롱 분리 순위

**Files:**
- Modify: `src/types/index.ts`, `src/app/api/analyze/handler.ts`, `src/app/api/analyze/handler.test.ts`

**Interfaces:**
- Consumes: `isShort`, `rankByViralScore`
- Produces: `AnalysisResult.trending: { long: TrendingVideo[]; short: TrendingVideo[] }` (UI가 사용)

- [ ] **Step 1: 실패하는 테스트**
  - 롱 12개 + 숏 12개 후보 → `trending.long` 10개·전부 롱, `trending.short` 10개·전부 숏
  - 그룹별 점수: `trending.long`의 점수 목록이 `rankByViralScore(롱 후보만, NOW, 10)`의 점수 목록과 같다 (숏이 섞여도 롱 점수가 안 바뀜)
  - `analyzeTrends`는 `[...long, ...short]` 20개를 받고, reasons가 두 목록 모두에 채워진다
  - 롱만 있으면 `short: []`, 후보 0개면 `{ long: [], short: [] }`
- [ ] **Step 2:** `npx vitest run src/app/api/analyze/handler.test.ts` → FAIL
- [ ] **Step 3:** 구현 (기존 테스트의 `trending` 단언은 `trending.long` 기준으로 갱신)
- [ ] **Step 4:** `npx vitest run src/app/api/analyze` PASS (page 테스트는 Task 5에서 맞춤 — 이 시점 tsc가 page에서 실패하면 Task 5와 같은 커밋으로 묶는다)
- [ ] **Step 5:** 커밋 `feat(trending): 숏/롱 그룹별 바이럴 순위`

### Task 5: UI — 탭·길이 칸·아이디어 배지

**Files:**
- Modify: `src/components/TrendingList.tsx`, `src/components/IdeaList.tsx`, `src/app/page.tsx`, `src/app/page.test.tsx`, `docs/ARCHITECTURE.md`

**Interfaces:**
- Consumes: `AnalysisResult.trending: { long, short }`, `ContentIdea.format`, `formatDuration`
- Produces: `TrendingList({ trending })`, `IdeaList({ ideas, trending })`

- [ ] **Step 1: 실패하는 테스트** (`page.test.tsx`, fixture: 롱 2개 `vid1`·`vid2`, 숏 1개 `s1`(45초))
  - `tab` 역할 `롱 영상 2`(aria-selected=true), `숏 영상 1`; 처음엔 롱 영상 제목만 보이고 숏 제목은 없음
  - `숏 영상 1` 탭 클릭 → 숏 제목 보이고 롱 제목 사라짐
  - 길이 칸: 롱 `12:34`, 숏 탭에서 `0:45`
  - 숏이 0개면 숏 탭 클릭 시 `최근 7일간 비슷한 주제의 숏 영상을 찾지 못했어요.`
  - 둘 다 0개면 탭 없이 기존 문구 `최근 7일간 비슷한 주제의 인기 영상을 찾지 못했어요.`
  - 아이디어: `format: "short"`면 `숏` 배지; 참고 영상은 `롱 #2`, `숏 #1`처럼 표시 (기존 `#n` 테스트 갱신)
- [ ] **Step 2:** `npx vitest run src/app/page.test.tsx` → FAIL
- [ ] **Step 3:** 구현. 탭은 `role="tablist"`/`role="tab"`/`aria-selected`, `useState<"long" | "short">("long")`. 표 grid에 길이 칸(`3.5rem`) 추가. 스타일은 `docs/UI_GUIDE.md`. `ARCHITECTURE.md`의 응답 형태 설명 갱신.
- [ ] **Step 4:** `npm run test`, `npm run lint`, `npx tsc --noEmit` 모두 통과
- [ ] **Step 5:** 커밋 `feat(ui): 바이럴 영상 숏/롱 탭과 아이디어 형식 표시`

### Task 6: 실제 확인

- [ ] dev 서버(`.next-dev`)에서 `@중절모경제학` 분석 → 두 탭에 영상, 길이 표시, 아이디어 배지 확인. 롱·숏 개수와 숏 최대 길이 ≤ 180초 확인.
