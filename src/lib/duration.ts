/** 이 길이(초) 이하이면 숏으로 본다. YouTube Shorts 최대 길이. */
export const SHORT_MAX_SECONDS = 180;

const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** YouTube contentDetails.duration(ISO 8601, 예: PT1H2M3S)을 초로. 읽을 수 없으면 null. */
export function parseIsoDuration(iso: string | undefined): number | null {
  if (!iso || iso === "P" || iso.endsWith("T")) return null;
  const m = ISO_DURATION.exec(iso);
  if (!m) return null;
  const [days, hours, minutes, seconds] = m.slice(1).map((v) => Number(v ?? 0));
  return days * 86_400 + hours * 3_600 + minutes * 60 + seconds;
}

/** 0초 초과 SHORT_MAX_SECONDS 이하면 숏. 길이를 모르거나 0초(라이브 등)는 롱. */
export function isShort(durationSeconds: number | null): boolean {
  return durationSeconds !== null && durationSeconds > 0 && durationSeconds <= SHORT_MAX_SECONDS;
}

/** 125 → "2:05", 3725 → "1:02:05". 길이를 모르거나 0초면 "—". */
export function formatDuration(durationSeconds: number | null): string {
  if (durationSeconds === null || durationSeconds <= 0) return "—";
  const h = Math.floor(durationSeconds / 3_600);
  const m = Math.floor((durationSeconds % 3_600) / 60);
  const s = String(durationSeconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
