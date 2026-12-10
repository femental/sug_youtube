import type { FormEvent } from "react";

interface ChannelFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  inputError: string | null;
}

export function ChannelForm({ value, onChange, onSubmit, loading, inputError }: ChannelFormProps) {
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!loading) onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-2">
      <div className="flex gap-2">
        <input
          type="text"
          aria-label="채널 주소"
          aria-invalid={inputError ? true : undefined}
          aria-describedby={inputError ? "channel-input-error" : "channel-input-hint"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="@handle, 채널 URL, 또는 UC… 채널 ID"
          className="min-w-0 flex-1 rounded-md border border-neutral-800 bg-neutral-900 px-4 py-3 text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-md bg-white px-4 py-3 font-medium text-black hover:bg-neutral-200 disabled:opacity-40"
        >
          분석
        </button>
      </div>
      {inputError ? (
        <p id="channel-input-error" className="text-sm text-red-500">
          {inputError}
        </p>
      ) : (
        <p id="channel-input-hint" className="text-xs text-neutral-500">
          예: @my_channel · https://www.youtube.com/@my_channel · UCxxxxxxxxxxxxxxxxxxxxxx
        </p>
      )}
      {loading && (
        <p role="status" className="flex items-center gap-2 text-sm text-neutral-400">
          <svg
            className="h-4 w-4 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            aria-hidden="true"
          >
            <path d="M12 3a9 9 0 1 0 9 9" strokeLinecap="round" />
          </svg>
          분석 중이에요. 보통 20~40초 걸려요.
        </p>
      )}
    </form>
  );
}
