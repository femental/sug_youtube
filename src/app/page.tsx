"use client";

import { useState } from "react";
import { ChannelForm } from "@/components/ChannelForm";
import { ChannelProfileCard } from "@/components/ChannelProfileCard";
import { ErrorPanel } from "@/components/ErrorPanel";
import { IdeaList } from "@/components/IdeaList";
import { TrendingList } from "@/components/TrendingList";
import { parseChannelInput } from "@/lib/parse-channel-input";
import type { AnalysisResult, ApiErrorBody } from "@/types";

type Status = "idle" | "loading" | "error" | "success";

const INVALID_INPUT_MESSAGE = "채널 주소, @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.";
const NETWORK_ERROR_MESSAGE = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
const UNKNOWN_ERROR_MESSAGE = "알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.";

function isApiErrorBody(body: unknown): body is ApiErrorBody {
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const error = (body as { error: unknown }).error;
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { message?: unknown }).message === "string"
  );
}

export default function Home() {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastChannel, setLastChannel] = useState("");

  async function analyze(channel: string) {
    setLastChannel(channel);
    setStatus("loading");
    setError(null);

    let res: Response;
    try {
      res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      });
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
      setStatus("error");
      return;
    }

    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // 본문이 JSON이 아니면 아래에서 알 수 없는 오류로 처리한다.
    }

    if (res.ok && body !== null && !isApiErrorBody(body)) {
      setResult(body as AnalysisResult);
      setStatus("success");
      return;
    }
    setError(isApiErrorBody(body) ? body.error.message : UNKNOWN_ERROR_MESSAGE);
    setStatus("error");
  }

  function handleSubmit() {
    const channel = input.trim();
    if (!parseChannelInput(channel)) {
      setInputError(INVALID_INPUT_MESSAGE);
      return;
    }
    setInputError(null);
    void analyze(channel);
  }

  const loading = status === "loading";

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <header className="space-y-4">
        <h1 className="text-2xl font-semibold text-white">YouTube Trend Finder</h1>
        <ChannelForm
          value={input}
          onChange={setInput}
          onSubmit={handleSubmit}
          loading={loading}
          inputError={inputError}
        />
      </header>

      {status === "error" && error && (
        <ErrorPanel message={error} onRetry={() => void analyze(lastChannel)} />
      )}

      {status === "success" && result && (
        <div key={result.generatedAt} className="animate-fade-in space-y-8">
          <ChannelProfileCard channel={result.channel} profile={result.profile} />
          <TrendingList trending={result.trending} />
          <IdeaList ideas={result.ideas} trending={result.trending} />
        </div>
      )}
    </main>
  );
}
