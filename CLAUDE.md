# 프로젝트: youtube-trend-finder

## 기술 스택
- Next.js 15 (App Router)
- TypeScript strict mode
- Tailwind CSS
- Vitest (테스트)
- 외부 API: YouTube Data API v3, NVIDIA API (OpenAI 호환, `openai` npm 패키지 + baseURL 변경)

## 아키텍처 규칙
- CRITICAL: 외부 API(YouTube, NVIDIA) 호출은 `src/services/`에서만 하고, 클라이언트는 반드시 `src/app/api/` 라우트 핸들러를 거칠 것
- CRITICAL: API 키(`YOUTUBE_API_KEY`, `NVIDIA_API_KEY`)는 서버 코드에서만 `process.env`로 읽을 것. `NEXT_PUBLIC_` 접두사 금지, 클라이언트 컴포넌트에서 `src/services/` import 금지
- CRITICAL: 테스트에서 실제 네트워크 호출 금지. `fetch`와 LLM 클라이언트는 주입/모킹할 것 (키 없이도 테스트·빌드가 통과해야 함)
- CRITICAL: 모듈 최상단에서 환경변수 누락 시 throw 하지 말 것. 요청 처리 시점에 검사하고 명확한 에러를 반환할 것 (키 없이도 `npm run build`가 성공해야 함)
- 컴포넌트는 `src/components/`, 타입은 `src/types/`, 순수 함수는 `src/lib/`, 외부 API 래퍼는 `src/services/`
- LLM 모델 ID는 `NVIDIA_MODEL` 환경변수 한 곳에서만 결정 (기본값 `nvidia/nemotron-3.5-lightning-30b-a3b`), 코드 여러 곳에 하드코딩 금지
- LLM 응답은 반드시 zod로 검증한 뒤 사용할 것

## 개발 프로세스
- CRITICAL: 새 기능 구현 시 반드시 테스트를 먼저 작성하고, 테스트가 통과하는 구현을 작성할 것 (TDD)
- 커밋 메시지는 conventional commits 형식을 따를 것 (feat:, fix:, docs:, refactor:)

## 환경변수
루트의 `.env.local` (gitignore) 에 둔다. 템플릿은 `.env.example`.
```
YOUTUBE_API_KEY=
NVIDIA_API_KEY=
NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
```

## 명령어
npm run dev      # 개발 서버
npm run build    # 프로덕션 빌드
npm run lint     # ESLint
npm run test     # 테스트 (vitest run)
