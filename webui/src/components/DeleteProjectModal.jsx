import { memo, useEffect, useRef } from "react";

function DeleteProjectModal({ open, onClose, onConfirm, projectName, loading = false, language }) {
  const backdropRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleBackdropClick(event) {
    if (event.target === backdropRef.current) onClose();
  }

  return (
    <div ref={backdropRef} onClick={handleBackdropClick} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="mx-4 w-full max-w-md overflow-hidden rounded-2xl bg-[#f5f0e8] shadow-2xl dark:bg-[#1e272e]">
        <div className="px-6 pt-6 pb-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" /></svg>
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink dark:text-white">{language === "en" ? "Delete Project" : "Hapus Project"}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
            {language === "en"
              ? `Delete \"${projectName || "this project"}\" and all chats inside it? This action cannot be undone.`
              : `Hapus \"${projectName || "project ini"}\" beserta semua chat di dalamnya? Tindakan ini tidak bisa dibatalkan.`}
          </p>
        </div>

        <div className="flex gap-3 px-6 pb-6">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl bg-white/60 px-3 py-2.5 text-xs font-medium text-ink/70 transition hover:bg-white dark:bg-slate-700 dark:text-white/80 dark:hover:bg-slate-600">
            {language === "en" ? "Cancel" : "Batal"}
          </button>
          <button type="button" onClick={onConfirm} disabled={loading} className="flex-1 rounded-xl bg-rose-500 px-3 py-2.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50">
            {loading ? (language === "en" ? "Deleting..." : "Menghapus...") : (language === "en" ? "Delete Project" : "Hapus Project")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default memo(DeleteProjectModal);