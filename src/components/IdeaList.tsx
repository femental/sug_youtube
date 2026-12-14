import type { AnalysisResult, ContentIdea } from "@/types";

interface IdeaListProps {
  ideas: ContentIdea[];
  trending: AnalysisResult["trending"];
}

const FORMAT_LABEL = { long: "롱", short: "숏" } as const;

export function IdeaList({ ideas, trending }: IdeaListProps) {
  if (ideas.length === 0) return null;

  // 참고 영상은 ②의 탭과 순번으로 가리킨다: "롱 #2", "숏 #1".
  const refById = new Map<string, string>([
    ...trending.long.map((v, i) => [v.id, `${FORMAT_LABEL.long} #${i + 1}`] as const),
    ...trending.short.map((v, i) => [v.id, `${FORMAT_LABEL.short} #${i + 1}`] as const),
  ]);

  return (
    <section className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <h2 className="text-sm font-medium text-neutral-400">③ 내 채널에 추천하는 아이디어</h2>
      <ol className="mt-4 space-y-4">
        {ideas.map((idea, i) => {
          const refs = idea.referenceVideoIds
            .map((id) => refById.get(id))
            .filter((ref): ref is string => ref !== undefined);
          return (
            <li key={`${i}-${idea.title}`} className="space-y-1">
              <p className="flex items-center gap-2">
                <span className="shrink-0 rounded-sm border border-neutral-700 px-1.5 py-0.5 text-xs text-neutral-400">
                  {FORMAT_LABEL[idea.format]}
                </span>
                <span className="font-medium text-white">{idea.title}</span>
              </p>
              <p className="text-sm leading-relaxed text-neutral-300">{idea.description}</p>
              {refs.length > 0 && (
                <p className="text-xs tabular-nums text-neutral-500">참고 영상 {refs.join(" · ")}</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
