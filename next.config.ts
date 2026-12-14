import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com" },
      { protocol: "https", hostname: "yt3.ggpht.com" },
    ],
  },
};

/**
 * dev 서버는 `.next-dev`, build는 `.next`를 쓴다.
 * 같은 폴더를 쓰면 dev 서버가 켜진 상태에서 build(예: Stop hook)가 돌 때
 * dev 산출물을 덮어써 500(Cannot find module)이 난다.
 */
export default function config(phase: string): NextConfig {
  return phase === PHASE_DEVELOPMENT_SERVER ? { ...nextConfig, distDir: ".next-dev" } : nextConfig;
}
