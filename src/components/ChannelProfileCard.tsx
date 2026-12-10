import Image from "next/image";
import type { ChannelInfo, ChannelProfile } from "@/types";

interface ChannelProfileCardProps {
  channel: ChannelInfo;
  profile: ChannelProfile;
}

export function ChannelProfileCard({ channel, profile }: ChannelProfileCardProps) {
  return (
    <section className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <h2 className="text-sm font-medium text-neutral-400">① 내 채널은 이런 채널이에요</h2>
      <div className="mt-4 flex items-center gap-3">
        {channel.thumbnailUrl && (
          <Image
            src={channel.thumbnailUrl}
            alt=""
            width={40}
            height={40}
            className="h-10 w-10 rounded-full"
          />
        )}
        <div>
          <p className="font-medium text-white">{channel.title}</p>
          {channel.handle && <p className="text-xs text-neutral-500">@{channel.handle}</p>}
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-neutral-300">{profile.summary}</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
        <dt className="text-neutral-500">주제</dt>
        <dd className="text-neutral-300">{profile.topics.join(", ")}</dd>
        <dt className="text-neutral-500">포맷</dt>
        <dd className="text-neutral-300">{profile.format}</dd>
        <dt className="text-neutral-500">타깃</dt>
        <dd className="text-neutral-300">{profile.audience}</dd>
        <dt className="text-neutral-500">키워드</dt>
        <dd>
          <ul className="flex flex-wrap gap-2">
            {profile.keywords.map((keyword) => (
              <li
                key={keyword}
                className="rounded-sm border border-amber-500/40 px-2 py-0.5 text-xs text-amber-500"
              >
                {keyword}
              </li>
            ))}
          </ul>
        </dd>
      </dl>
    </section>
  );
}
