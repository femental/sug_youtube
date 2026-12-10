import type { ContentIdea, TrendingVideo } from "@/types";

interface IdeaListProps {
  ideas: ContentIdea[];
  videos: TrendingVideo[];
}

export function IdeaList({ ideas, videos }: IdeaListProps) {
  if (ideas.length === 0) return null;

  const rankById = new Map(videos.map((v, i) => [v.id, i + 1]));

  return (
    <section className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <h2 className="text-sm font-medium text-neutral-400">③ 내 채널에 추천하는 아이디어</h2>
      <ol className="mt-4 space-y-4">
        {ideas.map((idea, i) => {
          const refs = idea.referenceVideoIds
            .map((id) => rankById.get(id))
            .filter((rank): rank is number => rank !== undefined);
          return (
            <li key={`${i}-${idea.title}`} className="space-y-1">
              <p className="font-medium text-white">{idea.title}</p>
              <p className="text-sm leading-relaxed text-neutral-300">{idea.description}</p>
              {refs.length > 0 && (
                <p className="text-xs tabular-nums text-neutral-500">
                  참고 영상 {refs.map((rank) => `#${rank}`).join(" ")}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
