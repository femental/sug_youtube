import type { ChannelInput } from "@/types";

const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
// 유니코드 문자·숫자·_·-·. (한글 핸들 허용), 3~30자. ES2017 target에서도 컴파일되도록 생성자로 만든다.
const HANDLE_RE = new RegExp("^[\\p{L}\\p{N}_.\\-]{3,30}$", "u");
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);

function toHandle(value: string): ChannelInput | null {
  return HANDLE_RE.test(value) ? { kind: "handle", value } : null;
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function parseUrl(input: string): URL | null {
  const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

/**
 * 채널 입력(@handle, YouTube 채널 URL, UC… ID)을 판별한다. 지원하지 않는 형식이면 null.
 * 클라이언트에서도 쓰므로 브라우저 표준 API(URL, decodeURIComponent)만 사용한다.
 */
export function parseChannelInput(raw: string): ChannelInput | null {
  const input = raw.trim();
  if (!input) return null;

  if (input.startsWith("@")) return toHandle(input.slice(1));
  if (CHANNEL_ID_RE.test(input)) return { kind: "id", value: input };

  const url = parseUrl(input);
  if (!url || !YOUTUBE_HOSTS.has(url.hostname)) return null;

  const [first, second] = url.pathname.split("/").filter(Boolean);
  if (!first) return null;

  if (first.startsWith("@")) {
    const decoded = safeDecode(first.slice(1));
    return decoded === null ? null : toHandle(decoded);
  }
  if (first === "channel" && second && CHANNEL_ID_RE.test(second)) {
    return { kind: "id", value: second };
  }
  return null;
}
