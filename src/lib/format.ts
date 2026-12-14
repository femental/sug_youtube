const MAN = 10_000;
const EOK = 100_000_000;

/**
 * n을 unit 단위로 나눠 소수 첫째 자리까지 버림하고 `.0`은 생략한다.
 * 버림이라 99999999가 "10000만"으로 올라가지 않는다. (unit/10)으로 먼저 나눠 부동소수 오차를 피한다.
 */
function scaled(n: number, unit: number): string {
  return String(Math.floor(n / (unit / 10)) / 10);
}

/** 숫자를 한국식으로 축약한다. 950 → "950", 12345 → "1.2만", 130000000 → "1.3억" */
export function formatKoreanCount(n: number): string {
  if (n >= EOK) return `${scaled(n, EOK)}억`;
  if (n >= MAN) return `${scaled(n, MAN)}만`;
  return String(Math.floor(n));
}
