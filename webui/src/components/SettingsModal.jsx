import { memo, useEffect, useRef, useState } from "react";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

const LANGUAGES = [
  { code: "id", label: "Bahasa Indonesia" },
  { code: "en", label: "English" },
];

const CONVERSATION_STYLES = [
  { value: "default", labelId: "Default", labelEn: "Default" },
  { value: "professional", labelId: "Professional", labelEn: "Professional" },
  { value: "friendly", labelId: "Ramah", labelEn: "Friendly" },
  { value: "critical", labelId: "Kritis", labelEn: "Critical" },
];

function SectionHeader({ title }) {
  return <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-400 mb-3">{title}</div>;
}

function SettingsModal({ open, onClose, language, onLanguageChange }) {
  const t = useT(language);
  const { dark, toggleTheme } = useLayout();
  const backdropRef = useRef(null);
  const [customInstructions, setCustomInstructions] = useState("");
  const [userName, setUserName] = useState("");
  const [conversationStyle, setConversationStyle] = useState("default");

  useEffect(() => {
    if (!open) return;
    const saved = typeof window !== "undefined" ? localStorage.getItem("chatSettings") : null;
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setCustomInstructions(parsed.customInstructions || "");
        setUserName(parsed.userName || "");
        setConversationStyle(parsed.conversationStyle || "default");
      } catch {}
    }
  }, [open]);

  function handleSave() {
    if (typeof window !== "undefined") {
      localStorage.setItem("chatSettings", JSON.stringify({ customInstructions, userName, conversationStyle }));
    }
    onClose();
  }

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function handleBackdropClick(e) {
    if (e.target === backdropRef.current) onClose();
  }

  return (
    <div
      ref={backdropRef}
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
    >
      <div className="w-full max-w-md mx-4 rounded-2xl bg-[#f5f0e8] dark:bg-[#1e272e] shadow-2xl overflow-hidden animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4">
          <h2 className="text-base font-semibold text-ink dark:text-white">
            {t("settingsTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink/50 dark:text-white/50 hover:bg-ink/10 dark:hover:bg-white/10 transition"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto px-6 pb-6">
          {/* General Section */}
          <section className="mb-6">
            <SectionHeader title="General" />

            {/* Language */}
            <div className="mb-4">
              <label className="block text-xs font-medium text-ink/70 dark:text-white/60 mb-2">
                {t("languageLabel")}
              </label>
              <div className="flex gap-2">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => onLanguageChange(lang.code)}
                    className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                      language === lang.code
                        ? "bg-coral text-white"
                        : "bg-white/60 dark:bg-slate-700 text-ink/70 dark:text-white/80 hover:bg-white dark:hover:bg-slate-600"
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Theme */}
            <div>
              <label className="block text-xs font-medium text-ink/70 dark:text-white/60 mb-2">
                {t("themeLabel")}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                    !dark
                      ? "bg-coral text-white"
                      : "bg-white/60 dark:bg-slate-700 text-ink/70 dark:text-white/80 hover:bg-white dark:hover:bg-slate-600"
                  }`}
                >
                  {t("lightMode")}
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                    dark
                      ? "bg-coral text-white"
                      : "bg-white/60 dark:bg-slate-700 text-ink/70 dark:text-white/80 hover:bg-white dark:hover:bg-slate-600"
                  }`}
                >
                  {t("darkMode")}
                </button>
              </div>
            </div>
          </section>

          {/* Chats Section */}
          <section>
            <SectionHeader title="Chats" />

            {/* Custom Instructions */}
            <div className="mb-4">
              <label className="block text-xs font-medium text-ink/70 dark:text-white/60 mb-2">
                {t("customInstructions")}
              </label>
              <textarea
                value={customInstructions}
                onChange={(event) => setCustomInstructions(event.target.value)}
                rows={4}
                placeholder={t("customInstructionsPlaceholder")}
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2.5 text-xs outline-none dark:border-white/20 dark:bg-slate-700 dark:text-white"
              />
            </div>

            {/* User Name */}
            <div className="mb-4">
              <label className="block text-xs font-medium text-ink/70 dark:text-white/60 mb-2">
                {t("userNameLabel")}
              </label>
              <input
                type="text"
                value={userName}
                onChange={(event) => setUserName(event.target.value)}
                placeholder={t("userNamePlaceholder")}
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2.5 text-xs outline-none dark:border-white/20 dark:bg-slate-700 dark:text-white"
              />
            </div>

            {/* Conversation Style */}
            <div>
              <label className="block text-xs font-medium text-ink/70 dark:text-white/60 mb-2">
                {t("conversationStyleLabel")}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {CONVERSATION_STYLES.map((style) => (
                  <button
                    key={style.value}
                    type="button"
                    onClick={() => setConversationStyle(style.value)}
                    className={`rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                      conversationStyle === style.value
                        ? "bg-coral text-white"
                        : "bg-white/60 dark:bg-slate-700 text-ink/70 dark:text-white/80 hover:bg-white dark:hover:bg-slate-600"
                    }`}
                  >
                    {language === "en" ? style.labelEn : style.labelId}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Actions */}
          <div className="mt-6">
            <button
              type="button"
              onClick={handleSave}
              className="w-full rounded-xl bg-coral px-3 py-2.5 text-xs font-semibold text-white hover:brightness-110 transition"
            >
              {t("save")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(SettingsModal);
