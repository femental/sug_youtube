import { describe, expect, it } from "vitest";
import { formatDuration, isShort, parseIsoDuration, SHORT_MAX_SECONDS } from "./duration";

describe("parseIsoDuration", () => {
  it.each([
    ["PT2M5S", 125],
    ["PT1H", 3600],
    ["P1DT2H3M4S", 93784],
    ["PT45S", 45],
    ["P0D", 0],
  ])("%s → %d초", (iso, seconds) => {
    expect(parseIsoDuration(iso)).toBe(seconds);
  });

  it.each([[undefined], [""], ["garbage"], ["P"], ["PT"]])(
    "%s 처럼 읽을 수 없는 값은 null",
    (iso) => {
      expect(parseIsoDuration(iso)).toBeNull();
    },
  );
});

describe("isShort", () => {
  it("숏 경계는 180초다", () => {
    expect(SHORT_MAX_SECONDS).toBe(180);
  });

  it.each([
    [180, true],
    [181, false],
    [1, true],
    [0, false],
    [null, false],
  ])("%s초 → %s", (seconds, expected) => {
    expect(isShort(seconds)).toBe(expected);
  });
});

describe("formatDuration", () => {
  it.each([
    [125, "2:05"],
    [45, "0:45"],
    [3725, "1:02:05"],
    [0, "—"],
    [null, "—"],
  ])("%s초 → %s", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});
