import { describe, expect, it } from "vitest";
import { parseChannelInput } from "./parse-channel-input";

const ID = "UCabcdefghijklmnopqrstu_"; // UC + 22자

describe("parseChannelInput", () => {
  describe("handle", () => {
    it("parses @handle and strips the @", () => {
      expect(parseChannelInput("@my_channel")).toEqual({ kind: "handle", value: "my_channel" });
    });

    it("trims surrounding whitespace", () => {
      expect(parseChannelInput("  @my.channel-1 \n")).toEqual({
        kind: "handle",
        value: "my.channel-1",
      });
    });

    it("parses https://www.youtube.com/@handle", () => {
      expect(parseChannelInput("https://www.youtube.com/@handle")).toEqual({
        kind: "handle",
        value: "handle",
      });
    });

    it("parses youtube.com/@handle/videos without scheme", () => {
      expect(parseChannelInput("youtube.com/@handle/videos")).toEqual({
        kind: "handle",
        value: "handle",
      });
    });

    it("parses m.youtube.com/@handle?x=1", () => {
      expect(parseChannelInput("m.youtube.com/@handle?x=1")).toEqual({
        kind: "handle",
        value: "handle",
      });
    });

    it("accepts a raw Korean handle", () => {
      expect(parseChannelInput("@요리하는곰")).toEqual({ kind: "handle", value: "요리하는곰" });
    });

    it("accepts a Korean handle inside a URL (not encoded)", () => {
      expect(parseChannelInput("https://www.youtube.com/@요리하는곰")).toEqual({
        kind: "handle",
        value: "요리하는곰",
      });
    });

    it("decodes a URL-encoded Korean handle", () => {
      const encoded = `https://www.youtube.com/@${encodeURIComponent("요리하는곰")}/videos`;
      expect(parseChannelInput(encoded)).toEqual({ kind: "handle", value: "요리하는곰" });
    });
  });

  describe("channel id", () => {
    it("parses a bare UC id", () => {
      expect(parseChannelInput(ID)).toEqual({ kind: "id", value: ID });
    });

    it("parses https://www.youtube.com/channel/UC...", () => {
      expect(parseChannelInput(`https://www.youtube.com/channel/${ID}`)).toEqual({
        kind: "id",
        value: ID,
      });
    });

    it("parses a channel URL with trailing path and no scheme", () => {
      expect(parseChannelInput(`youtube.com/channel/${ID}/featured`)).toEqual({
        kind: "id",
        value: ID,
      });
    });
  });

  describe("rejects", () => {
    it.each([
      ["empty string", ""],
      ["whitespace only", "   "],
      ["word without @", "mychannel"],
      ["/c/ custom url", "https://www.youtube.com/c/mychannel"],
      ["/user/ legacy url", "https://www.youtube.com/user/mychannel"],
      ["video url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
      ["short video url", "https://youtu.be/dQw4w9WgXcQ"],
      ["non-youtube host", "https://example.com/@handle"],
      ["handle too short", "@ab"],
      ["handle too long", `@${"a".repeat(31)}`],
      ["handle with invalid chars", "@hello world"],
      ["handle with symbols", "@hi!there"],
      ["UC id with wrong length", "UCabc"],
      ["channel url with bad id", "https://www.youtube.com/channel/UCabc"],
      ["bare @", "@"],
      ["malformed percent encoding", "https://www.youtube.com/@%E0%A4%A"],
    ])("%s", (_label, input) => {
      expect(parseChannelInput(input)).toBeNull();
    });
  });

  it("accepts handles at the length bounds (3 and 30)", () => {
    expect(parseChannelInput("@abc")).toEqual({ kind: "handle", value: "abc" });
    const h30 = "a".repeat(30);
    expect(parseChannelInput(`@${h30}`)).toEqual({ kind: "handle", value: h30 });
  });
});
