import { memo, useEffect, useRef, useState } from "react";

function CreateProjectModal({ open, onClose, onSubmit, language, saving = false }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const backdropRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setError("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!name.trim()) {
      setError(language === "en" ? "Project name is required." : "Nama project wajib diisi.");
      return;
    }
    setError("");
    await onSubmit({ name: name.trim(), description: description.trim() });
  }

  function handleBackdropClick(event) {
    if (event.target === backdropRef.current) onClose();
  }

  return (
    <div ref={backdropRef} onClick={handleBackdropClick} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="mx-4 w-full max-w-lg overflow-hidden rounded-2xl bg-[#f5f0e8] shadow-2xl dark:bg-[#1e272e]">
        <div className="flex items-center justify-between px-6 pt-5 pb-4">
          <h2 className="text-base font-semibold text-ink dark:text-white">{language === "en" ? "Create Project" : "Buat Project"}</h2>
          <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-ink/50 transition hover:bg-ink/10 dark:text-white/50 dark:hover:bg-white/10">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 pb-6">
          <div>
            <label className="mb-2 block text-xs font-medium text-ink/70 dark:text-white/60">{language === "en" ? "Project Name" : "Nama Project"}</label>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder={language === "en" ? "Enter project name" : "Masukkan nama project"} className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2.5 text-sm outline-none dark:border-white/20 dark:bg-slate-700" />
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-ink/70 dark:text-white/60">{language === "en" ? "Description (optional)" : "Deskripsi (opsional)"}</label>
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} placeholder={language === "en" ? "Short project description" : "Deskripsi singkat project"} className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2.5 text-sm outline-none dark:border-white/20 dark:bg-slate-700" />
          </div>

          {error ? <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p> : null}

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 rounded-xl bg-white/60 px-3 py-2.5 text-xs font-medium text-ink/70 transition hover:bg-white dark:bg-slate-700 dark:text-white/80 dark:hover:bg-slate-600">
              {language === "en" ? "Cancel" : "Batal"}
            </button>
            <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-coral px-3 py-2.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50">
              {saving ? (language === "en" ? "Creating..." : "Membuat...") : (language === "en" ? "Create Project" : "Buat Project")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default memo(CreateProjectModal);