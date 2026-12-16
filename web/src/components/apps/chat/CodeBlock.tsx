"use client";

import { useState } from "react";

type Props = {
  code: string;
  language?: string;
};

export default function CodeBlock({ code, language = "text" }: Props) {
  const [copied, setCopied] = useState(false);
  const label = language.trim() || "text";

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="not-prose my-3 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low overflow-hidden max-w-full">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container">
        <span className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant lowercase">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface dark:hover:bg-dark-surface transition-colors"
        >
          <span className="material-symbols-outlined text-sm" aria-hidden>
            {copied ? "check" : "content_copy"}
          </span>
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto m-0">
        <code className="font-code text-code-md text-light-on-surface dark:text-dark-on-surface whitespace-pre">
          {code}
        </code>
      </pre>
    </div>
  );
}
