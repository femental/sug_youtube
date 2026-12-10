# Step 0: project-setup

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/PRD.md`
- `/docs/ARCHITECTURE.md`
- `/docs/ADR.md`
- `/.gitignore`
- `/.claude/settings.json` (Stop 훅이 `npm run lint && npm run build && npm run test`를 실행한다)

이 레포에는 아직 앱 코드가 없다. 하네스 파일(`CLAUDE.md`, `docs/`, `scripts/`, `.claude/`, `phases/`)만 있다.

## 작업

Next.js 15 프로젝트 뼈대를 레포 루트에 만들고, 테스트·환경변수 설정을 마친다. 기능 코드는 작성하지 않는다.

### 1. Next.js 생성 (임시 디렉토리 → 루트로 병합)
- 루트가 비어 있지 않아 `create-next-app`이 거부할 수 있으므로, **임시 디렉토리**에 생성한 뒤 필요한 파일만 루트로 복사한다.
- `npx create-next-app@15 <임시경로> --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm` 에 비대화형으로 동작하는 플래그를 붙여 실행한다 (`npx create-next-app@15 --help`로 플래그 확인).
- 복사 대상: `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.*`, `eslint.config.*`, `postcss.config.*`, `src/`, `public/`, `next-env.d.ts`(gitignore 대상이어도 무방). 복사 후 `npm install`.
- `tsconfig.json`의 `"strict": true` 확인.
- `package.json`의 `name`은 `youtube-trend-finder`.

### 2. 의존성 추가
- 런타임: `openai`, `zod`
- 개발: `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`
- `package.json` scripts: `"test": "vitest run"` (watch 모드 금지 — 훅/CI에서 멈춘다)

### 3. Vitest 설정
- `vitest.config.ts`: `@` → `./src` alias, 기본 environment `node`, `include: ["src/**/*.test.{ts,tsx}"]`.
- 컴포넌트 테스트는 이후 step에서 파일 상단 `// @vitest-environment jsdom` 주석으로 jsdom을 쓴다.
- `src/lib/sanity.test.ts`에 `expect(1 + 1).toBe(2)` 수준의 샘플 테스트 1개 (Step 1에서 지워도 됨).

### 4. 환경변수 파일
- `.env.example` (커밋 대상):
  ```
  # YouTube Data API v3 키 (Google Cloud Console에서 발급)
  YOUTUBE_API_KEY=
  # NVIDIA API 키 (build.nvidia.com에서 발급)
  NVIDIA_API_KEY=
  # NVIDIA 모델 ID (OpenAI 호환 엔드포인트에서 쓸 모델)
  NVIDIA_MODEL=meta/llama-3.3-70b-instruct
  ```
- `.env.local`: `.env.example`과 같은 내용, 키 값은 비워 둔다 (사용자가 채움).
- `.gitignore`: 기존 항목을 **유지**하고 `.env`, `.env*.local`을 추가한다. `.env.example`은 반드시 추적되어야 한다 (`create-next-app`의 `.env*` 패턴을 그대로 가져오지 마라).

### 5. 기본 페이지 정리
- `src/app/page.tsx`: 템플릿 마케팅 콘텐츠를 지우고 `<main>` 안에 제목 "YouTube Trend Finder" 한 줄만 둔다.
- `src/app/layout.tsx`: `<html lang="ko">`, metadata title "YouTube Trend Finder", body 배경 `#0a0a0a`(docs/UI_GUIDE.md).
- `src/app/globals.css`: 템플릿의 라이트/다크 변수와 그라데이션 등을 걷어내고 Tailwind import + 배경/글자색만 남긴다.
- `public/`의 템플릿 SVG는 삭제해도 된다.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm run test
test -f .env.example && test -f .env.local
git check-ignore -q .env.local && ! git check-ignore -q .env.example
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - `src/app`, `src/lib`가 존재하고 ARCHITECTURE.md 디렉토리 구조를 따르는가?
   - ADR 기술 스택(Next.js 15, TS strict, Tailwind, Vitest)을 벗어나지 않았는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/0-mvp/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"` (설치한 패키지, vitest 설정 위치, env 파일 생성 여부 포함)
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- `CLAUDE.md`, `docs/`, `scripts/`, `.claude/`, `phases/`를 덮어쓰거나 지우지 마라. 이유: 하네스 가드레일과 실행기다.
- `.gitignore`의 기존 `phases/**/*-output.json` 항목을 지우지 마라. 이유: execute.py 출력물이 커밋된다.
- `.env.local`에 실제 키나 임의의 가짜 키를 넣지 마라. 이유: 사용자가 직접 채운다.
- `rm -rf`를 쓰지 마라. 이유: PreToolUse 훅이 차단한다. 임시 디렉토리는 남겨 두거나 `rm -r`로 지운다.
- 기능 코드(services, 컴포넌트, API route)를 만들지 마라. 이유: 이후 step의 범위다.
- Next.js 16 이상을 설치하지 마라. 이유: ADR-001은 Next.js 15다.
