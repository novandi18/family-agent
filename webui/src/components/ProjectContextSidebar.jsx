import { memo, useEffect, useRef, useState } from "react";
import { API_BASE } from "../constants";

const DEFAULT_AGENTS = ["Ayah", "Ibu", "Kakak", "Adik", "Nenek"];

function Section({ title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="border-b border-black/5 dark:border-white/10">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center justify-between px-4 py-4 text-left">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">{title}</span>
        <svg className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open ? <div className="px-4 pb-4">{children}</div> : null}
    </section>
  );
}

function ProjectContextSidebar({
  project,
  projectMemoryText,
  agentMemory,
  files,
  tags,
  versions,
  onSaveProjectMemory,
  onSaveAgentMemory,
  onUploadFiles,
  onRestoreVersion,
  onDeleteProject,
  language,
}) {
  const [projectMemoryDraft, setProjectMemoryDraft] = useState("");
  const [agentDrafts, setAgentDrafts] = useState({});
  const fileInputRef = useRef(null);

  useEffect(() => {
    const next = {};
    for (const agent of DEFAULT_AGENTS) {
      const current = agentMemory.find((item) => item.agent_name === agent);
      next[agent] = current?.memory_content || "";
    }
    setAgentDrafts(next);
  }, [agentMemory]);

  useEffect(() => {
    setProjectMemoryDraft(projectMemoryText || "");
  }, [projectMemoryText]);

  async function handleProjectMemorySubmit(event) {
    event.preventDefault();
    await onSaveProjectMemory(projectMemoryDraft.trim());
  }

  function handleFileChange(event) {
    const nextFiles = Array.from(event.target.files || []);
    if (nextFiles.length > 0) onUploadFiles(nextFiles);
    event.target.value = "";
  }

  const fileLimitReached = files.length >= 10;

  return (
    <div className="h-full overflow-y-auto">
      <Section title="Project" defaultOpen={true}>
        <div className="rounded-2xl bg-white/60 p-3 dark:bg-slate-700">
          <div className="text-sm font-semibold">{project?.name || "Project"}</div>
          <div className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{project?.description || "Context, files, and memory for the selected project."}</div>
          {tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {tags.map((tag) => (
                <span key={tag.name} className="rounded-full bg-black/5 px-2 py-1 text-[10px] text-slate-500 dark:bg-white/5 dark:text-slate-300">#{tag.name}</span>
              ))}
            </div>
          ) : null}
          <button type="button" onClick={onDeleteProject} className="mt-4 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10">
            {language === "en" ? "Delete Project" : "Hapus Project"}
          </button>
        </div>
      </Section>

      <Section title="Project Memory" defaultOpen={true}>
        <form onSubmit={handleProjectMemorySubmit} className="space-y-2">
          <textarea value={projectMemoryDraft} onChange={(event) => setProjectMemoryDraft(event.target.value)} placeholder={language === "en" ? "Write project memory here" : "Tulis memory project di sini"} rows={6} className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs outline-none dark:border-white/20 dark:bg-slate-700" />
          <button type="submit" className="rounded-xl bg-coral px-3 py-2 text-xs font-semibold text-white">Save Memory</button>
        </form>
      </Section>

      <Section title="Agent Memory" defaultOpen={false}>
        <div className="space-y-3">
          {DEFAULT_AGENTS.map((agent) => (
            <div key={agent} className="rounded-2xl bg-white/60 p-3 dark:bg-slate-700">
              <div className="mb-2 text-xs font-semibold">{agent}</div>
              <textarea rows={3} value={agentDrafts[agent] || ""} onChange={(event) => setAgentDrafts((current) => ({ ...current, [agent]: event.target.value }))} className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs outline-none dark:border-white/20 dark:bg-slate-700" placeholder={`Memory for ${agent}`} />
              <button type="button" onClick={() => onSaveAgentMemory(agent, agentDrafts[agent] || "")} className="mt-2 rounded-xl border border-black/10 px-3 py-1.5 text-[11px] font-semibold dark:border-white/10">Save</button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Files" defaultOpen={false}>
        <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />
        <div className="mb-3 text-[11px] text-slate-500 dark:text-slate-400">{language === "en" ? `Project files ${files.length}/10` : `File project ${files.length}/10`}</div>
        <button type="button" disabled={fileLimitReached} onClick={() => fileInputRef.current?.click()} className="rounded-xl bg-dusk px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">Upload Files</button>
        {fileLimitReached ? <div className="mt-2 text-[11px] text-rose-500 dark:text-rose-400">{language === "en" ? "Maximum 10 files per project." : "Maksimal 10 file per project."}</div> : null}
        <div className="mt-3 space-y-2">
          {files.map((file) => (
            <a key={file.id} href={`${API_BASE}/files/${file.id}`} className="block rounded-xl bg-white/60 px-3 py-2 text-xs text-ink transition hover:bg-white dark:bg-slate-700 dark:text-[#e2e0dc] dark:hover:bg-slate-600">
              <div className="font-semibold">{file.original_name}</div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{file.file_kind} · {(file.size_bytes / 1024).toFixed(1)} KB</div>
            </a>
          ))}
        </div>
      </Section>

      <Section title="Version History" defaultOpen={false}>
        <div className="space-y-2">
          {versions.map((version) => (
            <div key={version.id} className="rounded-xl bg-white/60 px-3 py-2 dark:bg-slate-700">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold">v{version.version_number}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{version.reason}</div>
                </div>
                <button type="button" onClick={() => onRestoreVersion(version.id)} className="rounded-lg border border-black/10 px-2.5 py-1 text-[10px] font-semibold dark:border-white/10">Restore</button>
              </div>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

export default memo(ProjectContextSidebar);