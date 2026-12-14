interface ErrorPanelProps {
  message: string;
  onRetry: () => void;
}

export function ErrorPanel({ message, onRetry }: ErrorPanelProps) {
  return (
    <section role="alert" className="rounded-md border border-neutral-800 bg-[#141414] p-6">
      <p className="text-sm text-red-500">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 text-sm text-neutral-500 hover:text-neutral-300"
      >
        다시 시도
      </button>
    </section>
  );
}
