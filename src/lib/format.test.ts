import { describe, expect, it } from "vitest";
import { formatKoreanCount } from "./format";

describe("formatKoreanCount", () => {
  it("returns small integers as-is without commas", () => {
    expect(formatKoreanCount(0)).toBe("0");
    expect(formatKoreanCount(950)).toBe("950");
    expect(formatKoreanCount(9999)).toBe("9999");
  });

  it("drops fractional parts below 10,000", () => {
    expect(formatKoreanCount(12.7)).toBe("12");
  });

  it("formats 만 units with one decimal", () => {
    expect(formatKoreanCount(12345)).toBe("1.2만");
    expect(formatKoreanCount(820000)).toBe("82만");
  });

  it("omits .0 at the 만 boundary", () => {
    expect(formatKoreanCount(10000)).toBe("1만");
    expect(formatKoreanCount(10001)).toBe("1만");
  });

  it("stays in 만 just below 1억 without rolling over to 10000만", () => {
    expect(formatKoreanCount(99999999)).toBe("9999.9만");
  });

  it("formats 억 units with one decimal", () => {
    expect(formatKoreanCount(100000000)).toBe("1억");
    expect(formatKoreanCount(130000000)).toBe("1.3억");
    expect(formatKoreanCount(1234567890)).toBe("12.3억");
  });
});
