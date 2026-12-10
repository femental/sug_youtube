import Image from "next/image";
import { formatKoreanCount } from "@/lib/format";
import type { TrendingVideo } from "@/types";

interface TrendingListProps {
  videos: TrendingVideo[];
}

export function TrendingList({ videos }: TrendingListProps) {
  return (
    <section className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <h2 className="text-sm font-medium text-neutral-400">② 최근 7일, 비슷한 주제에서 뜨는 영상</h2>
      {videos.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-500">
          최근 7일간 비슷한 주제의 인기 영상을 찾지 못했어요.
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-[1.5rem_120px_1fr_4.5rem_5.5rem_3rem] gap-4 border-b border-neutral-800 px-2 pb-2 text-xs text-neutral-500">
            <span>#</span>
            <span />
            <span>영상</span>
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
                  className="grid grid-cols-[1.5rem_120px_1fr_4.5rem_5.5rem_3rem] items-center gap-4 px-2 py-3 hover:bg-[#1c1c1c]"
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
      )}
    </section>
  );
}
