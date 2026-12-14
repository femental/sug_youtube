// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ImgHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisResult, ApiErrorBody, TrendingVideo } from "@/types";
import Home from "./page";

vi.mock("next/image", () => ({
  default: ({ src, alt, width, height }: ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={String(src)} alt={alt} width={width} height={height} />
  ),
}));

const INVALID_INPUT_MESSAGE = "채널 주소, @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.";
const LOADING_MESSAGE = "분석 중이에요. 보통 20~40초 걸려요.";
const EMPTY_TRENDING_MESSAGE = "최근 7일간 비슷한 주제의 인기 영상을 찾지 못했어요.";
const NETWORK_ERROR_MESSAGE = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
const NOT_FOUND_MESSAGE = "채널을 찾을 수 없어요. 주소를 다시 확인해 주세요.";

function makeVideo(id: string, title: string, overrides: Partial<TrendingVideo> = {}): TrendingVideo {
  return {
    id,
    title,
    description: "",
    tags: [],
    channelId: `UC_${id}`,
    channelTitle: `채널 ${id}`,
    publishedAt: "2026-12-08T00:00:00Z",
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    viewCount: 820_000,
    likeCount: 10_000,
    commentCount: 500,
    durationSeconds: 754,
    channelSubscriberCount: 12_000,
    metrics: { viewsPerHour: 12_345, engagementRate: 0.013, outlierRatio: 68.3, viralScore: 87 },
    reason: `${title}가 뜬 이유`,
    ...overrides,
  };
}

function makeResult(overrides: Partial<AnalysisResult> = {}): AnalysisResult {
  return {
    channel: {
      id: "UCabcdefghijklmnopqrstuv",
      title: "내 요리 채널",
      handle: "my_channel",
      subscriberCount: 5_000,
      uploadsPlaylistId: "UUabcdefghijklmnopqrstuv",
      thumbnailUrl: "https://yt3.ggpht.com/abc=s88",
    },
    profile: {
      summary: "자취생을 위한 10분 요리 채널",
      topics: ["자취 요리", "간편식"],
      format: "10분 내외 레시피 영상",
      audience: "20대 자취생",
      keywords: ["자취요리", "10분레시피", "편의점조합"],
    },
    trending: [makeVideo("vid1", "편의점 꿀조합 TOP5"), makeVideo("vid2", "전자레인지 계란찜")],
    ideas: [
      {
        title: "편의점 재료로 10분 한 끼",
        description: "편의점 재료만으로 만드는 레시피",
        format: "long",
        referenceVideoIds: ["vid2"],
      },
    ],
    generatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function jsonResponse(body: AnalysisResult | ApiErrorBody, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function submit(value: string) {
  const user = userEvent.setup();
  const input = screen.getByRole("textbox", { name: "채널 주소" });
  await user.clear(input);
  await user.type(input, value);
  await user.click(screen.getByRole("button", { name: "분석" }));
  return user;
}

describe("Home page", () => {
  it("잘못된 입력은 형식 에러 문구를 보여주고 요청하지 않는다", async () => {
    render(<Home />);
    await submit("not a channel");

    expect(screen.getByText(INVALID_INPUT_MESSAGE)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("정상 입력은 /api/analyze에 POST하고 로딩 중에는 버튼을 비활성화한다", async () => {
    let resolve!: (res: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));

    render(<Home />);
    await submit("@my_channel");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/analyze");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ channel: "@my_channel" });

    expect(screen.getByText(LOADING_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "분석" })).toBeDisabled();

    resolve(jsonResponse(makeResult()));

    expect(await screen.findByText("자취생을 위한 10분 요리 채널")).toBeInTheDocument();
    expect(screen.queryByText(LOADING_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "분석" })).toBeEnabled();
  });

  it("결과로 채널 프로필, 키워드 3개, 영상 제목, 아이디어 제목을 보여준다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeResult()));

    render(<Home />);
    await submit("@my_channel");

    expect(await screen.findByText("자취생을 위한 10분 요리 채널")).toBeInTheDocument();
    expect(screen.getByText("내 요리 채널")).toBeInTheDocument();
    for (const keyword of ["자취요리", "10분레시피", "편의점조합"]) {
      expect(screen.getByText(keyword)).toBeInTheDocument();
    }
    expect(screen.getByText("편의점 꿀조합 TOP5")).toBeInTheDocument();
    expect(screen.getByText("전자레인지 계란찜")).toBeInTheDocument();
    expect(screen.getByText("편의점 꿀조합 TOP5가 뜬 이유")).toBeInTheDocument();
    expect(screen.getByText("편의점 재료로 10분 한 끼")).toBeInTheDocument();
  });

  it("조회수와 시간당 조회수는 한국식으로 축약하고 점수를 보여준다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeResult()));

    render(<Home />);
    await submit("@my_channel");

    const link = await screen.findByRole("link", { name: /편의점 꿀조합 TOP5/ });
    expect(within(link).getByText("82만")).toBeInTheDocument();
    expect(within(link).getByText("1.2만")).toBeInTheDocument();
    expect(within(link).getByText("87")).toBeInTheDocument();
  });

  it("아이디어의 참고 영상은 트렌드 순번(#n)으로 표시한다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeResult()));

    render(<Home />);
    await submit("@my_channel");

    const ideaTitle = await screen.findByText("편의점 재료로 10분 한 끼");
    const idea = ideaTitle.closest("li");
    expect(idea).not.toBeNull();
    expect(within(idea!).getByText(/#2/)).toBeInTheDocument();
  });

  it("영상 행은 유튜브 새 탭 링크다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeResult()));

    render(<Home />);
    await submit("@my_channel");

    const link = await screen.findByRole("link", { name: /편의점 꿀조합 TOP5/ });
    expect(link).toHaveAttribute("href", "https://www.youtube.com/watch?v=vid1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("trending이 비어 있으면 빈 상태 문구를 보여준다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeResult({ trending: [], ideas: [] })));

    render(<Home />);
    await submit("@my_channel");

    expect(await screen.findByText(EMPTY_TRENDING_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("에러 응답은 message를 보여주고 [다시 시도]로 마지막 입력값을 재요청한다", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: "CHANNEL_NOT_FOUND", message: NOT_FOUND_MESSAGE } }, 404),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(makeResult()));

    render(<Home />);
    const user = await submit("@missing_channel");

    expect(await screen.findByText(NOT_FOUND_MESSAGE)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      channel: "@missing_channel",
    });
    expect(await screen.findByText("자취생을 위한 10분 요리 채널")).toBeInTheDocument();
    expect(screen.queryByText(NOT_FOUND_MESSAGE)).not.toBeInTheDocument();
  });

  it("네트워크 실패는 서버 연결 실패 문구를 보여준다", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    render(<Home />);
    await submit("@my_channel");

    expect(await screen.findByText(NETWORK_ERROR_MESSAGE)).toBeInTheDocument();
  });

  it("결과 화면에서도 입력창이 유지되어 다른 채널을 다시 분석할 수 있다", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(makeResult()));
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeResult({ profile: { ...makeResult().profile, summary: "두 번째 채널 요약" } }),
      ),
    );

    render(<Home />);
    await submit("@my_channel");
    await screen.findByText("자취생을 위한 10분 요리 채널");

    await submit("@other_channel");

    await waitFor(() => expect(screen.getByText("두 번째 채널 요약")).toBeInTheDocument());
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      channel: "@other_channel",
    });
  });
});
