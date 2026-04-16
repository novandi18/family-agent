import { createContext, useContext, useEffect, useRef, useState } from "react";
import SettingsModal from "./SettingsModal";

export const LayoutContext = createContext({ leftOpen: true, dark: false, toggleTheme: () => {}, dropHandlerRef: { current: null }, language: "id", setLanguage: () => {} });
export function useLayout() { return useContext(LayoutContext); }

function SunIcon() {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m8.66-13.66l-.71.71M4.05 19.95l-.71.71M21 12h-1M4 12H3m16.66 7.66l-.71-.71M4.05 4.05l-.71-.71M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.005 9.005 0 0012 21a9.005 9.005 0 008.354-5.646z" />
    </svg>
  );
}

export default function ChatLayout({ sidebar, header, messages, input, contextPanel }) {
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [mobilePanel, setMobilePanel] = useState(null); // "left" | "right" | null
  const [dark, setDark] = useState(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("theme");
      if (saved) return saved === "dark";
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  });
  const [language, setLanguageRaw] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("lang") || "id";
    }
    return "id";
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragCounter = useRef(0);
  const dropHandlerRef = useRef(null);

  function setLanguage(lang) {
    setLanguageRaw(lang);
    localStorage.setItem("lang", lang);
  }

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    if (contextPanel) setRightOpen(true);
  }, [contextPanel]);

  function toggleTheme() { setDark((v) => !v); }

  function handleDragEnter(e) {
    e.preventDefault();
    dragCounter.current++;
    if (e.dataTransfer?.types?.includes("Files")) setDragging(true);
  }
  function handleDragLeave(e) {
    e.preventDefault();
    dragCounter.current--;
    if (dragCounter.current <= 0) { dragCounter.current = 0; setDragging(false); }
  }
  function handleDragOver(e) { e.preventDefault(); }
  function handleDrop(e) {
    e.preventDefault();
    dragCounter.current = 0;
    setDragging(false);
    const files = e.dataTransfer?.files;
    if (files?.length && dropHandlerRef.current) {
      dropHandlerRef.current(files);
    }
  }

  return (
    <LayoutContext.Provider value={{ leftOpen, dark, toggleTheme, dropHandlerRef, language, setLanguage }}>
    <div
      className={`relative h-screen overflow-hidden bg-[#f5f0e8] text-ink dark:bg-[#151a1e] dark:text-[#e2e0dc] ${dark ? "dark" : ""}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >

      {/* Drag overlay */}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-coral/10 dark:bg-coral/20 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-coral bg-white/80 dark:bg-[#1e272e]/80 px-10 py-8 text-center shadow-lg">
            <svg className="mx-auto h-10 w-10 text-coral" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            <p className="mt-3 text-sm font-semibold text-ink dark:text-white">{language === "en" ? "Drop images here" : "Letakkan gambar di sini"}</p>
            <p className="mt-1 text-[11px] text-slate-500">{language === "en" ? "PNG, JPG, JPEG · max 10 MB · up to 5 images" : "PNG, JPG, JPEG · maks 10 MB · hingga 5 gambar"}</p>
          </div>
        </div>
      )}
      {/* Mobile overlay */}
      {mobilePanel && (
        <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMobilePanel(null)} />
      )}

      <div className="flex h-full">
        {/* ── LEFT SIDEBAR ── */}
        <aside
          className={`hidden lg:flex flex-col flex-shrink-0 border-r border-white/10 bg-dusk text-white transition-all duration-300 ease-in-out ${
            leftOpen ? "w-[260px]" : "w-[60px]"
          }`}
        >
          <div className="flex items-center justify-between px-3 py-3">
            {leftOpen && <span className="text-xs font-semibold uppercase tracking-[0.2em] text-white/50 pl-1">{language === "en" ? "Family Agents" : "Family Agents"}</span>}
            <button
              type="button"
              onClick={() => setLeftOpen(!leftOpen)}
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white transition"
              aria-label="Toggle sidebar"
            >
              <svg className={`h-4 w-4 transition-transform duration-300 ${leftOpen ? "" : "rotate-180"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">{sidebar}</div>
          {/* Settings button */}
          <div className="flex-shrink-0 px-3 py-3">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-white/60 hover:bg-white/10 hover:text-white transition w-full ${
                leftOpen ? "" : "justify-center"
              }`}
              title={language === "en" ? "Settings" : "Pengaturan"}
            >
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              {leftOpen && <span className="text-xs font-medium">{language === "en" ? "Settings" : "Pengaturan"}</span>}
            </button>
          </div>
        </aside>

        {/* Mobile left sidebar */}
        <aside className={`fixed inset-y-0 left-0 z-40 flex w-[280px] flex-col bg-dusk text-white transition-transform duration-300 ease-in-out lg:hidden ${mobilePanel === "left" ? "translate-x-0" : "-translate-x-full"}`}>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-white/50">{language === "en" ? "Sessions" : "Sesi"}</span>
            <button type="button" onClick={() => setMobilePanel(null)} className="flex h-7 w-7 items-center justify-center rounded-lg text-white/60 hover:bg-white/10">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">{sidebar}</div>
          {/* Settings button (mobile) */}
          <div className="flex-shrink-0 px-4 py-3">
            <button
              type="button"
              onClick={() => { setSettingsOpen(true); setMobilePanel(null); }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-white/60 hover:bg-white/10 hover:text-white transition"
            >
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span className="text-xs font-medium">{language === "en" ? "Settings" : "Pengaturan"}</span>
            </button>
          </div>
        </aside>

        {/* Mobile right sidebar */}
        {contextPanel ? (
          <aside className={`fixed inset-y-0 right-0 z-40 flex w-[320px] max-w-[88vw] flex-col border-l border-black/5 bg-[#efe7db] text-ink transition-transform duration-300 ease-in-out dark:border-white/10 dark:bg-[#11161a] dark:text-[#e2e0dc] lg:hidden ${mobilePanel === "right" ? "translate-x-0" : "translate-x-full"}`}>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{language === "en" ? "Context" : "Konteks"}</span>
              <button type="button" onClick={() => setMobilePanel(null)} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-black/5 dark:text-white/60 dark:hover:bg-white/10">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{contextPanel}</div>
          </aside>
        ) : null}

        {/* ── MAIN ── */}
        <main className="relative flex min-w-0 flex-1 flex-col">
          {/* Header bar */}
          <header className="flex items-center gap-2 bg-[#f5f0e8] dark:bg-[#151a1e] px-4 py-2.5">
            {/* Mobile hamburger */}
            <button type="button" onClick={() => setMobilePanel("left")} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/60 hover:bg-ink/5 dark:hover:bg-white/10 lg:hidden">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            <div className="min-w-0 flex-1">{header}</div>
            {contextPanel ? (
              <button type="button" onClick={() => setMobilePanel("right")} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/60 hover:bg-ink/5 dark:hover:bg-white/10 lg:hidden" title={language === "en" ? "Open context" : "Buka konteks"}>
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h2m0-14h8a2 2 0 012 2v10a2 2 0 01-2 2H9m0-14v14" /></svg>
              </button>
            ) : null}
            {contextPanel ? (
              <button type="button" onClick={() => setRightOpen((value) => !value)} className="hidden h-8 w-8 items-center justify-center rounded-lg text-ink/60 transition hover:bg-ink/5 dark:text-white/60 dark:hover:bg-white/10 lg:flex" title={rightOpen ? (language === "en" ? "Hide project context" : "Sembunyikan konteks proyek") : (language === "en" ? "Show project context" : "Tampilkan konteks proyek")}>
                <svg className={`h-4 w-4 transition-transform ${rightOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
              </button>
            ) : null}
          </header>

          {/* Chat scroll area fills remaining height */}
          <section className="min-h-0 flex-1 overflow-hidden">{messages}</section>

          {/* Sticky input bar */}
          <div className="flex-shrink-0">{input}</div>
        </main>

        {contextPanel ? (
          <aside className={`hidden overflow-hidden flex-shrink-0 bg-[#efe7db] text-ink transition-all duration-300 dark:bg-[#11161a] dark:text-[#e2e0dc] lg:flex lg:flex-col ${rightOpen ? "w-[320px] border-l border-black/5 dark:border-white/10" : "w-0 border-l-0"}`}>
            {rightOpen ? (
              <>
                <div className="border-b border-black/5 px-4 py-3 dark:border-white/10">
                  <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{language === "en" ? "Project Context" : "Konteks Proyek"}</span>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">{contextPanel}</div>
              </>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
    <SettingsModal
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      language={language}
      onLanguageChange={setLanguage}
    />
    </LayoutContext.Provider>
  );
}