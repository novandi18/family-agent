import { memo, useState, useRef, useEffect } from "react";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

function statusDot(status) {
  if (status === "running") return "bg-amber-400";
  if (status === "error") return "bg-rose-400";
  return "bg-emerald-400";
}

function MoveMenu({ chat, projects, generalProjectId, onMove, onDelete, language }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const handleMove = (projectId) => {
    onMove(chat.session_id, projectId);
    setOpen(false);
  };

  const handleDelete = () => {
    if (window.confirm(language === "en" ? "Delete this chat?" : "Hapus chat ini?")) {
      onDelete(chat.session_id);
      setOpen(false);
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        className="flex h-6 w-6 items-center justify-center rounded-lg text-white/50 transition hover:bg-white/10 hover:text-white"
        title={language === "en" ? "More actions" : "Aksi lainnya"}
      >
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-7 z-50 min-w-[180px] rounded-xl border border-white/10 bg-slate-800 py-1.5 shadow-xl">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/40">
            {language === "en" ? "Move to" : "Pindahkan ke"}
          </div>
          <button
            type="button"
            onClick={() => handleMove(generalProjectId)}
            disabled={chat.project_id === generalProjectId}
            className="w-full px-2.5 py-1.5 text-left text-xs text-white/80 transition hover:bg-white/8 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            All Chats
          </button>
          {projects.map((project) => (
            <button
              key={project.project_id}
              type="button"
              onClick={() => handleMove(project.project_id)}
              disabled={chat.project_id === project.project_id}
              className="w-full px-2.5 py-1.5 text-left text-xs text-white/80 transition hover:bg-white/8 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {project.name}
            </button>
          ))}
          <div className="my-1.5 border-t border-white/10"></div>
          <button
            type="button"
            onClick={handleDelete}
            className="w-full px-2.5 py-1.5 text-left text-xs text-rose-400 transition hover:bg-rose-500/10"
          >
            {language === "en" ? "Delete Chat" : "Hapus Chat"}
          </button>
        </div>
      )}
    </div>
  );
}

function SectionHeader({ title, open, onToggle, trailing }) {
  return (
    <div className="flex items-center gap-2 px-1">
      <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">{title}</div>
      <div className="ml-auto flex items-center gap-1">
        {trailing}
        <button type="button" onClick={onToggle} className="flex h-7 w-7 items-center justify-center rounded-lg text-white/45 transition hover:bg-white/10 hover:text-white">
          <svg className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}

function ProjectRow({ project, isActive, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(project.project_id)}
      className={`w-full rounded-xl px-3 py-2.5 text-left text-sm transition ${isActive ? "bg-white/16 text-white" : "text-white/80 hover:bg-white/8"}`}
    >
      <div className="flex items-center gap-3">
        <svg className="h-4 w-4 shrink-0 text-white/75" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5A1.5 1.5 0 014.5 6h4.379a1.5 1.5 0 011.06.44l1.12 1.12A1.5 1.5 0 0012.12 8H19.5A1.5 1.5 0 0121 9.5v8A1.5 1.5 0 0119.5 19h-15A1.5 1.5 0 013 17.5v-10z" /></svg>
        <span className="min-w-0 flex-1 truncate">{project.name}</span>
      </div>
    </button>
  );
}

function ChatRow({ chat, activeSessionId, onSelect, projects, generalProjectId, onMove, onDelete, language }) {
  const active = chat.session_id === activeSessionId;
  return (
    <button
      type="button"
      onClick={() => onSelect(chat.session_id)}
      className={`w-full rounded-xl px-3 py-2.5 text-left transition ${active ? "bg-white/15" : "hover:bg-white/8"}`}
    >
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${statusDot(chat.status)}`} />
        <span className="min-w-0 flex-1 truncate text-sm">{chat.title}</span>
        <MoveMenu chat={chat} projects={projects} generalProjectId={generalProjectId} onMove={onMove} onDelete={onDelete} language={language} />
      </div>
      <div className="mt-1 line-clamp-1 pl-3.5 text-[10px] leading-4 text-white/40">{chat.last_message || "Kosong"}</div>
    </button>
  );
}

function SidebarSessions({
  projects,
  activeProjectId,
  generalChats,
  activeSessionId,
  onSelectProject,
  onCreateProject,
  onSelectChat,
  onNewGeneralChat,
  onMoveChat,
  onDeleteChat,
  generalProjectId,
  searchQuery,
  onSearchChange,
}) {
  const { leftOpen, language } = useLayout();
  const t = useT(language);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [allChatsOpen, setAllChatsOpen] = useState(true);

  if (!leftOpen) {
    return (
      <div className="flex h-full flex-col items-center gap-2 pt-3">
        <button type="button" onClick={onCreateProject} className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral text-white text-sm font-bold transition hover:brightness-110" title={language === "en" ? "New project" : "Proyek baru"}>+</button>
        <button type="button" onClick={onNewGeneralChat} className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-white/70 transition hover:bg-white/10 hover:text-white" title={t("newSession")}>+</button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col animate-fade-in">
      <div className="flex-1 overflow-y-auto sidebar-scroll px-3 pt-3 pb-3">
        <section className="space-y-2">
          <div className="rounded-xl border border-white/10 bg-slate-800 px-2 py-1.5">
            <input value={searchQuery} onChange={(event) => onSearchChange(event.target.value)} placeholder={language === "en" ? "Search chats" : "Cari chat"} className="w-full bg-transparent px-1 py-1 text-xs text-white outline-none placeholder:text-white/35" />
          </div>
          <button type="button" onClick={onNewGeneralChat} className="w-full rounded-xl bg-coral px-3 py-2.5 text-left text-sm font-semibold text-white transition hover:brightness-110">{t("newSession")}</button>
        </section>

        <section className="mt-5 space-y-2">
          <SectionHeader
            title={language === "en" ? "Projects" : "Projects"}
            open={projectsOpen}
            onToggle={() => setProjectsOpen((value) => !value)}
            trailing={
              <button type="button" onClick={onCreateProject} className="flex h-7 w-7 items-center justify-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white" title={language === "en" ? "New project" : "Proyek baru"}>
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" /></svg>
              </button>
            }
          />
          {projectsOpen ? (
            <div className="space-y-1">
              {projects.length > 0 ? projects.map((project) => (
                <ProjectRow key={project.project_id} project={project} isActive={project.project_id === activeProjectId} onSelect={onSelectProject} />
              )) : (
                <div className="rounded-xl border border-white/10 bg-slate-800 px-3 py-3 text-xs text-white/45">{language === "en" ? "No projects yet." : "Belum ada project."}</div>
              )}
            </div>
          ) : null}
        </section>

        <section className="mt-6 space-y-2">
          <SectionHeader title="All Chats" open={allChatsOpen} onToggle={() => setAllChatsOpen((value) => !value)} />
          {allChatsOpen ? (
            <div className="space-y-1">
              {generalChats.length > 0 ? generalChats.map((chat) => (
                <ChatRow key={chat.session_id} chat={chat} activeSessionId={activeSessionId} onSelect={onSelectChat} projects={projects} generalProjectId={generalProjectId} onMove={onMoveChat} onDelete={onDeleteChat} language={language} />
              )) : (
                <div className="rounded-xl border border-white/10 bg-slate-800 px-3 py-3 text-xs text-white/45">{language === "en" ? "No general chats yet." : "Belum ada chat umum."}</div>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default memo(SidebarSessions);