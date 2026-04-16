import { memo } from "react";

function ServerIcon() {
  return (
    <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
    </svg>
  );
}

function BackendOffline({ onRetry, retrying, language }) {
  const id = language === "en";
  return (
    <div className="flex h-screen items-center justify-center bg-[#f5f0e8] dark:bg-[#151a1e] px-4">
      <div className="w-full max-w-sm text-center">
        {/* Icon */}
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400">
          <ServerIcon />
        </div>

        {/* Heading */}
        <h1 className="text-xl font-semibold text-ink dark:text-white">
          {id ? "Server unreachable" : "Server tidak dapat dijangkau"}
        </h1>

        {/* Body */}
        <p className="mt-3 text-sm leading-6 text-slate-500 dark:text-slate-400">
          {id
            ? "The backend server isn't running or can't be reached. Make sure it's started before using the app."
            : "Server backend belum berjalan atau tidak dapat dijangkau. Pastikan server sudah dinyalakan sebelum menggunakan aplikasi."}
        </p>

        {/* Command hint */}
        <div className="mt-4 rounded-xl bg-white dark:bg-white/5 border border-sand/50 dark:border-white/10 px-4 py-3 text-left">
          <p className="text-[10px] uppercase tracking-widest text-slate-400 mb-1.5">
            {id ? "Start the server" : "Cara menjalankan server"}
          </p>
          <code className="text-xs font-mono text-ink dark:text-[#e2e0dc]">
            python server.py
          </code>
        </div>

        {/* Retry button */}
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-coral px-6 py-2.5 text-sm font-semibold text-white hover:brightness-110 transition disabled:opacity-60"
        >
          {retrying ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              {id ? "Connecting…" : "Mencoba…"}
            </>
          ) : (
            <>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              {id ? "Try again" : "Coba lagi"}
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export default memo(BackendOffline);
