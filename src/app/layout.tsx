import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YouTube Trend Finder",
  description: "내 채널과 비슷한 주제에서 최근 7일간 뜨는 영상을 찾아 분석합니다.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="bg-[#0a0a0a] text-neutral-300 antialiased">
        {children}
      </body>
    </html>
  );
}
