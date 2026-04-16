export default function TypingIndicator({ label = "Thinking" }) {
  return (
    <div className="inline-flex items-center gap-3 rounded-full border border-white/70 bg-white/90 px-4 py-2 text-xs font-medium text-slate-600 shadow-sm">
      <span>{label}</span>
      <span className="flex gap-1">
        <span className="h-2 w-2 animate-bounce rounded-full bg-coral [animation-delay:-0.2s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-coral [animation-delay:-0.1s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-coral" />
      </span>
    </div>
  );
}