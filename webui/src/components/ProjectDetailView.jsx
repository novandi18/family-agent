import { memo } from "react";

function statusDot(status) {
  if (status === "running") return "bg-amber-400";
  if (status === "error") return "bg-rose-400";
  return "bg-emerald-400";
}

function ProjectDetailView({ project, chats, activeSessionId, onOpenChat, composer, error, language }) {
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col px-4 py-6">
        <div className="px-6 py-3 text-center">
          <h2 className="text-2xl font-semibold text-ink dark:text-white">{project?.name || "Project"}</h2>
          {project?.description ? <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">{project.description}</p> : null}
        </div>

        <div className="mt-4 w-full">
          {error ? <div className="px-6 pt-4 text-sm font-medium text-rose-700 dark:text-rose-400">{error}</div> : null}
          {composer}
        </div>

        <div className="mt-6 rounded-3xl border border-black/5 bg-white/70 px-5 py-5 dark:border-white/10 dark:bg-slate-800">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-400">{language === "en" ? "Chats" : "Chats"}</div>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {chats.length > 0 ? chats.map((chat) => {
              const active = (chat.chat_id || chat.session_id) === activeSessionId;
              return (
                <button
                  key={chat.chat_id || chat.session_id}
                  type="button"
                  onClick={() => onOpenChat(chat.chat_id || chat.session_id)}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition ${active ? "border-coral/40 bg-coral/10" : "border-black/5 hover:bg-black/[0.03] dark:border-white/10 dark:hover:bg-slate-700/50"}`}
                >
                  <div className="flex items-center gap-3">
                    <span className={`h-2 w-2 rounded-full ${statusDot(chat.status)}`} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink dark:text-white">{chat.title}</span>
                    {chat.pinned ? <span className="rounded-full bg-black/5 px-2 py-1 text-[10px] text-slate-500 dark:bg-white/5 dark:text-slate-300">Pinned</span> : null}
                  </div>
                  <div className="mt-1 line-clamp-1 pl-5 text-xs text-slate-500 dark:text-slate-400">{chat.last_message || (language === "en" ? "Empty chat" : "Chat kosong")}</div>
                </button>
              );
            }) : (
              <div className="rounded-2xl border border-dashed border-black/10 px-4 py-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                {language === "en" ? "No chats yet. Write a prompt above to create the first chat." : "Belum ada chat. Tulis prompt di atas untuk membuat chat pertama."}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(ProjectDetailView);