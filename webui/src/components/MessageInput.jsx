import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

const MAX_HEIGHT = 200;
const MAX_IMAGES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ACCEPTED_TYPES = ["image/png", "image/jpeg"];

function validateImageFile(file) {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Only PNG, JPG, JPEG allowed.";
  if (file.size > MAX_FILE_SIZE) return `Max 10 MB per image. "${file.name}" is too large.`;
  return null;
}

function MessageInput({ onSubmit, disabled, onStop, mode, onModeChange, debug, onDebugChange, onImagesChange, maxWidthClassName = "max-w-[700px]", availableModels = [], selectedModel = "", onModelChange, modelsLoading = false, sending = false }) {
  const { dropHandlerRef, language } = useLayout();
  const t = useT(language);
  const [value, setValue] = useState("");
  const [images, setImages] = useState([]); // { file, preview }[]
  const [imgError, setImgError] = useState("");
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const canSubmit = value.trim().length > 0 && !disabled && !sending;

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, MAX_HEIGHT) + "px";
  }, []);

  function handleChange(event) {
    setValue(event.target.value);
    autoResize();
  }

  function handleSubmit(event) {
    if (event) event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSubmit(trimmed, images.map((i) => i.file));
    setValue("");
    clearImages();
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
    }
  }

  /* ── Image handling ── */
  function addImages(files) {
    setImgError("");
    const incoming = Array.from(files);
    setImages((prev) => {
      const remaining = MAX_IMAGES - prev.length;
      if (remaining <= 0) {
        setImgError(`Max ${MAX_IMAGES} images allowed.`);
        return prev;
      }
      const valid = [];
      for (const file of incoming) {
        if (valid.length >= remaining) {
          setImgError(`Max ${MAX_IMAGES} images. Some files were skipped.`);
          break;
        }
        const err = validateImageFile(file);
        if (err) { setImgError(err); continue; }
        valid.push({ file, preview: URL.createObjectURL(file) });
      }
      const next = [...prev, ...valid];
      onImagesChange?.(next.map((i) => i.file));
      return next;
    });
  }

  function removeImage(index) {
    setImages((prev) => {
      URL.revokeObjectURL(prev[index].preview);
      const next = prev.filter((_, i) => i !== index);
      onImagesChange?.(next.map((i) => i.file));
      return next;
    });
    setImgError("");
  }

  function clearImages() {
    setImages((prev) => { prev.forEach((i) => URL.revokeObjectURL(i.preview)); return []; });
    onImagesChange?.([]);
  }

  function handleFileSelect(event) {
    if (event.target.files) addImages(event.target.files);
    event.target.value = "";
  }

  // Register addImages for global drag-and-drop in ChatLayout
  const addImagesRef = useRef(addImages);
  addImagesRef.current = addImages;
  useEffect(() => {
    if (dropHandlerRef) dropHandlerRef.current = (files) => addImagesRef.current(files);
    return () => { if (dropHandlerRef) dropHandlerRef.current = null; };
  }, [dropHandlerRef]);

  return (
    <form onSubmit={handleSubmit} className="bg-[#f5f0e8] dark:bg-[#151a1e]">
      <div className={`mx-auto w-full ${maxWidthClassName} px-4 py-3`}>
        <div className="rounded-xl border border-sand/50 dark:border-white/10 bg-white dark:bg-slate-800">
          {/* Image previews */}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-2.5">
              {images.map((img, i) => (
                <div key={i} className="group relative h-14 w-14 overflow-hidden rounded-lg border border-sand/50 dark:border-white/10">
                  <img src={img.preview} alt={`upload-${i}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removeImage(i)}
                    className="absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition group-hover:opacity-100"
                    title="Remove"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              ))}
              <span className="self-end text-[10px] text-slate-400">{images.length}/{MAX_IMAGES}</span>
            </div>
          )}
          {imgError && <div className="px-3 pt-1.5 text-[11px] text-rose-500 dark:text-rose-400">{imgError}</div>}

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={t("inputPlaceholder")}
            className="min-h-[36px] max-h-[200px] w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-sm leading-5 text-ink dark:text-[#e2e0dc] outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 textarea-autosize"
          />

          {/* Bottom bar: controls left, send right */}
          <div className="flex items-center justify-between px-2 pb-2">
            <div className="flex items-center gap-1">
              {/* Mode select */}
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-sand/50 dark:border-white/10 bg-paper/60 dark:bg-slate-700 px-2 py-1.5 text-ink dark:text-[#e2e0dc]">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">{t("modeLabel")}</span>
                <select
                  value={mode}
                  onChange={(event) => onModeChange(event.target.value)}
                  className="bg-transparent text-xs font-medium outline-none dark:text-[#e2e0dc]"
                >
                  <option value="normal">{t("modeChat")}</option>
                  <option value="meeting2">{t("modeMeeting")}</option>
                  <option value="debate">{t("modeDebate")}</option>
                  <option value="planning">{t("modePlanning")}</option>
                  <option value="research">{t("modeResearch")}</option>
                </select>
              </label>
              <label className="inline-flex max-w-[180px] items-center gap-1.5 rounded-lg border border-sand/50 dark:border-white/10 bg-paper/60 dark:bg-slate-700 px-2 py-1.5 text-ink dark:text-[#e2e0dc]">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">{t("modelLabel")}</span>
                <select
                  value={selectedModel}
                  onChange={(event) => onModelChange?.(event.target.value)}
                  className="max-w-[120px] truncate bg-transparent text-xs font-medium outline-none dark:text-[#e2e0dc]"
                >
                  {modelsLoading ? <option value="">{t("loadingModels")}</option> : null}
                  {!modelsLoading && availableModels.length === 0 ? <option value="">{t("noModels")}</option> : null}
                  {!modelsLoading ? availableModels.map((model) => (
                    <option key={model.name} value={model.name}>{model.name}</option>
                  )) : null}
                </select>
              </label>
              {/* Image upload */}
              <input ref={fileInputRef} type="file" accept=".png,.jpg,.jpeg" multiple className="hidden" onChange={handleFileSelect} />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-ink/5 dark:hover:bg-white/10 hover:text-ink dark:hover:text-white transition"
                title={`${t("attachImages")} (${images.length}/${MAX_IMAGES})`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </button>
              {/* Debug toggle */}
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-sand/50 dark:border-white/10 bg-paper/60 dark:bg-slate-700 px-2 py-1.5 text-ink dark:text-[#e2e0dc] cursor-pointer">
                <input
                  type="checkbox"
                  checked={debug}
                  onChange={(event) => onDebugChange(event.target.checked)}
                  className="h-3 w-3 rounded"
                />
                <span className="text-[10px] uppercase tracking-wider text-slate-400">{t("debugLabel")}</span>
              </label>
            </div>
            {/* Send / Stop button */}
            {disabled ? (
              <button
                type="button"
                onClick={onStop}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-rose-500 px-4 text-xs font-semibold text-white transition hover:brightness-105"
              >
                <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" /></svg>
                {t("stopButton")}
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-coral px-4 text-xs font-semibold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending && (
                  <svg className="h-3 w-3 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                )}
                {t("sendButton")}
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

export default memo(MessageInput);