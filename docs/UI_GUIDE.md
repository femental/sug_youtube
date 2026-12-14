# UI 디자인 가이드

## 디자인 원칙
1. 도구처럼 보여야 한다. 마케팅 페이지가 아니라 매번 열어 쓰는 분석 대시보드다.
2. 숫자가 주인공이다. 조회수·시간당 조회수·점수는 오른쪽 정렬, 고정폭 숫자(`tabular-nums`)로 한눈에 비교되게 한다.
3. 한 화면에서 끝낸다. 결과 화면에서도 입력창을 위에 유지해 바로 다른 채널을 분석할 수 있게 한다.

## AI 슬롭 안티패턴 — 하지 마라
| 금지 사항 | 이유 |
|-----------|------|
| backdrop-filter: blur() | glass morphism은 AI 템플릿의 가장 흔한 징후 |
| gradient-text (배경 그라데이션 텍스트) | AI가 만든 SaaS 랜딩의 1번 특징 |
| "Powered by AI" 배지 | 기능이 아니라 장식. 사용자에게 가치 없음 |
| box-shadow 글로우 애니메이션 | 네온 글로우 = AI 슬롭 |
| 보라/인디고 브랜드 색상 | "AI = 보라색" 클리셰 |
| 모든 카드에 동일한 rounded-2xl | 균일한 둥근 모서리는 템플릿 느낌 |
| 배경 gradient orb (blur-3xl 원형) | 모든 AI 랜딩 페이지에 있는 장식 |
| 유튜브 빨강(#ff0000) 브랜드 흉내 | 유튜브 공식 서비스처럼 보이면 안 됨 |

## 색상
### 배경
| 용도 | 값 |
|------|------|
| 페이지 | #0a0a0a |
| 카드 | #141414 |
| 테이블 행 hover | #1c1c1c |

### 텍스트
| 용도 | 값 |
|------|------|
| 주 텍스트 | text-white |
| 본문 | text-neutral-300 |
| 보조 | text-neutral-400 |
| 비활성 | text-neutral-500 |

### 포인트 / 시맨틱 색상
| 용도 | 값 |
|------|------|
| 포인트 (점수, 키워드 태그, 포커스 링) | #f59e0b (amber-500) |
| 에러 | #ef4444 |
| 중립/구분선 | #262626 (neutral-800) |

포인트 색은 한 화면에 꼭 필요한 곳(바이럴 점수, 키워드 태그, 입력 포커스)에만 쓴다.

## 컴포넌트
### 카드 (섹션 ①②③)
```
rounded-md bg-[#141414] border border-neutral-800 p-6
```

### 버튼
```
Primary: rounded-md bg-white text-black px-4 py-3 font-medium hover:bg-neutral-200 disabled:opacity-40
Text:    text-neutral-500 hover:text-neutral-300
```

### 입력 필드
```
rounded-md bg-neutral-900 border border-neutral-800 px-4 py-3 text-white
placeholder:text-neutral-500 focus:outline-none focus:border-amber-500
```

### 키워드 태그
```
rounded-sm border border-amber-500/40 text-amber-500 px-2 py-0.5 text-xs
```

### 트렌드 테이블 (섹션 ②)
- 위에 `롱 영상 N` / `숏 영상 N` 탭 (기본 롱). 선택 탭은 흰 글자 + 흰 밑줄, 나머지는 `text-neutral-500`
- 열: 썸네일(120×68) | 제목·채널명·왜 떴나 | 길이(m:ss) | 조회수 | 시간당 조회수 | 점수
- 숫자 열: `text-right tabular-nums`, 조회수는 한국식 축약(1.2만, 82만, 1.3억)
- 행 전체가 링크 (`target="_blank" rel="noopener noreferrer"`)
- "왜 떴나"는 `text-sm text-neutral-400` 한 줄, 넘치면 말줄임

### 상태 표시
- 로딩: 버튼 비활성화 + 인라인 스피너 + "분석 중이에요. 보통 20~40초 걸려요."
- 에러: 카드 안에 `text-red-500` 문구 + Text 버튼 [다시 시도]
- 빈 상태: 섹션 ② 카드 안에 `text-neutral-500` 문구 (한 탭만 비면 그 탭 안에 "…숏 영상을 찾지 못했어요.")

## 레이아웃
- 전체 너비: max-w-5xl, 좌우 패딩 px-6
- 정렬: 좌측 정렬 기본. 히어로식 중앙 정렬 금지
- 간격: 카드 내부 gap-3~4, 섹션 간 space-y-8
- 순서: 헤더(제목 + 입력창) → ① 채널 프로필 → ② 트렌드 Top 10 → ③ 아이디어

## 타이포그래피
| 용도 | 스타일 |
|------|--------|
| 페이지 제목 | text-2xl font-semibold text-white |
| 섹션 제목 | text-sm font-medium text-neutral-400 |
| 본문 | text-sm text-neutral-300 leading-relaxed |
| 숫자 강조 (점수) | text-base font-semibold tabular-nums text-amber-500 |

## 애니메이션
- 결과 등장 시 fade-in (0.3s)
- 로딩 스피너 회전
- 그 외 모든 애니메이션 금지

## 아이콘
- SVG 인라인, strokeWidth 1.5, 텍스트와 같은 색
- 아이콘 컨테이너(둥근 배경 박스)로 감싸지 않는다
- 아이콘 라이브러리 추가 금지 (필요한 2~3개만 인라인)
