"use client";

import Image from "next/image";
import { useState } from "react";
import { formatDuration } from "@/lib/duration";
import { formatKoreanCount } from "@/lib/format";
import type { AnalysisResult, TrendingVideo } from "@/types";

type Format = keyof AnalysisResult["trending"];

interface TrendingListProps {
  trending: AnalysisResult["trending"];
}

const TABS: { format: Format; label: string }[] = [
  { format: "long", label: "롱 영상" },
  { format: "short", label: "숏 영상" },
];

const GRID = "grid-cols-[1.5rem_120px_1fr_3.5rem_4.5rem_5.5rem_3rem]";

export function TrendingList({ trending }: TrendingListProps) {
  const [selected, setSelected] = useState<Format>("long");
  const isEmpty = trending.long.length === 0 && trending.short.length === 0;
  const videos = trending[selected];

  return (
    <section className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <h2 className="text-sm font-medium text-neutral-400">② 최근 7일, 비슷한 주제에서 뜨는 영상</h2>
      {isEmpty ? (
        <p className="mt-4 text-sm text-neutral-500">
          최근 7일간 비슷한 주제의 인기 영상을 찾지 못했어요.
        </p>
      ) : (
        <>
          <div role="tablist" className="mt-4 flex gap-4 border-b border-neutral-800">
            {TABS.map(({ format, label }) => {
              const active = format === selected;
              return (
                <button
                  key={format}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelected(format)}
                  className={`-mb-px border-b-2 px-1 pb-2 text-sm ${
                    active
                      ? "border-white font-medium text-white"
                      : "border-transparent text-neutral-500 hover:text-neutral-300"
                  }`}
                >
                  {label} <span className="tabular-nums">{trending[format].length}</span>
                </button>
              );
            })}
          </div>
          {videos.length === 0 ? (
            <p className="mt-4 text-sm text-neutral-500">
              최근 7일간 비슷한 주제의 {selected === "short" ? "숏" : "롱"} 영상을 찾지 못했어요.
            </p>
          ) : (
            <VideoTable videos={videos} />
          )}
        </>
      )}
    </section>
  );
}

function VideoTable({ videos }: { videos: TrendingVideo[] }) {
  return (
    <>
      <div className={`mt-4 grid ${GRID} gap-4 border-b border-neutral-800 px-2 pb-2 text-xs text-neutral-500`}>
        <span>#</span>
        <span />
        <span>영상</span>
        <span className="text-right">길이</span>
        <span className="text-right">조회수</span>
        <span className="text-right">시간당 조회수</span>
        <span className="text-right">점수</span>
      </div>
      <ol className="divide-y divide-neutral-800">
        {videos.map((video, i) => (
          <li key={video.id}>
            <a
              href={`https://www.youtube.com/watch?v=${video.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`grid ${GRID} items-center gap-4 px-2 py-3 hover:bg-[#1c1c1c]`}
            >
              <span className="text-sm tabular-nums text-neutral-500">{i + 1}</span>
              <Image
                src={video.thumbnailUrl}
                alt=""
                width={120}
                height={68}
                className="h-[68px] w-[120px] rounded-sm object-cover"
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-white">
                  {video.title}
                </span>
                <span className="block truncate text-xs text-neutral-500">
                  {video.channelTitle}
                </span>
                {video.reason && (
                  <span className="block truncate text-sm text-neutral-400">
                    {video.reason}
                  </span>
                )}
              </span>
              <span className="text-right text-sm tabular-nums text-neutral-300">
                {formatDuration(video.durationSeconds)}
              </span>
              <span className="text-right text-sm tabular-nums text-neutral-300">
                {formatKoreanCount(video.viewCount)}
              </span>
              <span className="text-right text-sm tabular-nums text-neutral-300">
                {formatKoreanCount(video.metrics.viewsPerHour)}
              </span>
              <span className="text-right text-base font-semibold tabular-nums text-amber-500">
                {video.metrics.viralScore}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </>
  );
}
