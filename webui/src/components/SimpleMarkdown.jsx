import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * SimpleMarkdown — renders full Markdown via react-markdown + remark-gfm.
 *
 * Supports: headings, bold/italic, bullet & numbered lists, code blocks,
 * inline code, tables, links, blockquotes, horizontal rules, etc.
 */
function SimpleMarkdown({ text, className = "" }) {
  if (!text) return null;

  return (
    <div className={`prose-agent ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="mt-4 mb-2 text-lg font-bold text-ink dark:text-white">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-3 mb-1.5 text-base font-bold text-ink dark:text-white">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-2.5 mb-1 text-sm font-semibold text-ink dark:text-white">{children}</h3>,
          h4: ({ children }) => <h4 className="mt-2 mb-1 text-sm font-semibold text-ink dark:text-white">{children}</h4>,
          p: ({ children }) => <p className="mb-2 last:mb-0 whitespace-pre-wrap">{children}</p>,
          ul: ({ children }) => <ul className="mb-2 ml-4 list-disc space-y-0.5">{children}</ul>,
          ol: ({ children }) => <ol className="mb-2 ml-4 list-decimal space-y-0.5">{children}</ol>,
          li: ({ children }) => <li className="text-inherit">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-coral underline underline-offset-2 hover:text-coral/80">
              {children}
            </a>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-slate-300 pl-3 italic text-slate-600 dark:border-slate-600 dark:text-slate-400">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-3 border-slate-200 dark:border-slate-700" />,
          code: ({ className: codeClassName, children }) => {
            // In react-markdown v10, block code is wrapped in <pre><code>
            // Inline code has no className and no newlines
            if (!codeClassName && !String(children).includes("\n")) {
              return (
                <code className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] font-mono text-rose-600 dark:bg-slate-700 dark:text-rose-400">
                  {children}
                </code>
              );
            }
            return (
              <code className={codeClassName}>
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-5 text-slate-100 dark:bg-slate-950">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="border-b border-slate-300 dark:border-slate-600">{children}</thead>,
          tbody: ({ children }) => <tbody>{children}</tbody>,
          tr: ({ children }) => <tr className="border-b border-slate-200 dark:border-slate-700">{children}</tr>,
          th: ({ children }) => <th className="px-2 py-1.5 text-left font-semibold text-ink dark:text-white">{children}</th>,
          td: ({ children }) => <td className="px-2 py-1.5">{children}</td>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export default memo(SimpleMarkdown);
