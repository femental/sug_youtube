# 바이럴 영상 숏/롱 분리 — 설계 (short)

## 의도
숏과 롱은 제작 방식이 달라서, 다음에 만들 형식에 맞는 참고 영상을 따로 보려는 것.
② "최근 7일, 비슷한 주제에서 뜨는 영상"을 롱/숏 탭으로 나눠 본다.

## 목표 / 비목표
- 목표: 롱·숏 각각 **따로 점수를 매긴** 상위 10개를 탭으로 보여준다. 표에 영상 길이 칸 추가.
- 목표: ③ 아이디어는 한 목록을 유지하되 각 아이디어에 숏/롱 표시.
- 비목표: 검색을 숏/롱으로 따로 하지 않는다(search.list 할당량 2배). 세로/가로 판별 안 함.
- 안티골: 섞어서 점수를 매긴 뒤 탭으로 나누기만 하는 것 — 숏의 시간당 조회수가 압도해 한쪽 탭이 비게 된다.

## 제약
- YouTube API에 "쇼츠 여부" 값이 없다 → 길이로 판단. **0초 초과 180초 이하 = 숏**, 그 외(길이 모름·0초 포함) = 롱.
  3분 이하 가로 일반 영상도 숏으로 분류되는 한계는 감수.
- 길이는 videos.list에 `contentDetails` part를 추가해 얻는다. 같은 호출이라 할당량 추가 없음.
- LLM 응답의 아이디어 형식은 zod enum으로 검증.

## 접근 (검토한 것)
1. **숏/롱 따로 순위 (채택)**: 후보를 길이로 나눠 `rankByViralScore`를 그룹별로 호출. 점수가 상대평가라 그룹 내에서 매겨야 공정.
2. 섞어서 순위 후 탭 필터: 구현은 가장 작지만 안티골에 해당.
3. search.list에 `videoDuration` 필터로 따로 검색: 숏(<4분) 경계가 쇼츠(≤3분)와 다르고 할당량 2배.

## 설계
- 타입: `VideoStats.durationSeconds: number | null`. `AnalysisResult.trending`을 `{ long: TrendingVideo[]; short: TrendingVideo[] }`로 변경.
  `ContentIdea.format: "short" | "long"`.
- `src/lib`: ISO 8601 길이(`PT1H2M3S`) → 초 파싱, 숏 판별, 길이 표시(`m:ss`/`h:mm:ss`) 순수 함수.
- `src/services/youtube.ts`: videos.list part에 `contentDetails` 추가, `durationSeconds` 채움.
- handler: 후보를 숏/롱으로 나눠 각각 상위 10개. `analyzeTrends`에는 두 목록을 합쳐 넘기고, 프롬프트에 영상별 형식·길이를 표시.
- UI: ②에 `롱 영상 N` / `숏 영상 N` 탭(기본 롱), 길이 칸. 빈 탭은 "찾지 못했어요" 안내.
  ③ 아이디어에 숏/롱 배지, 참고 영상은 "롱 #2"처럼 탭과 순위로 표시.

## 빌더 재량
배지·탭 스타일은 `docs/UI_GUIDE.md`를 따른다. 문서(ARCHITECTURE.md)의 응답 형태 설명 갱신.
