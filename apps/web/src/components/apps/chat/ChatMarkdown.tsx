"use client";

import type { ReactNode } from "react";
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import CodeBlock from "./CodeBlock";

function extractText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (typeof node === "object" && node !== null && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractText(props?.children);
  }
  return "";
}

const components: Components = {
  pre({ children }) {
    return <>{children}</>;
  },
  code({ className, children }) {
    const text = extractText(children).replace(/\n$/, "");
    const langMatch = /language-([\w+-]+)/.exec(className || "");
    const isBlock =
      Boolean(langMatch) ||
      (typeof children !== "string" && text.includes("\n")) ||
      text.includes("\n");

    if (!isBlock) {
      return (
        <code className="font-code text-code-sm bg-light-surface-container dark:bg-dark-surface-container px-1.5 py-0.5 rounded">
          {children}
        </code>
      );
    }

    return <CodeBlock code={text} language={langMatch?.[1] || "text"} />;
  },
};

export default function ChatMarkdown({ content }: { content: string }) {
  return (
    <div className="chat-md font-body [&_p]:my-2 [&_ul]:list-disc [&_ul]:ps-5 [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_a]:text-light-primary dark:[&_a]:text-dark-primary [&_h1]:font-headline [&_h1]:text-headline-md [&_h2]:font-title [&_h2]:text-headline-sm [&_h3]:font-title [&_h3]:text-title-md [&_blockquote]:border-l-2 [&_blockquote]:border-light-outline-variant dark:[&_blockquote]:border-dark-outline-variant [&_blockquote]:ps-3 [&_blockquote]:text-light-on-surface-variant [&_table]:w-full [&_table]:text-body-sm [&_th]:border [&_td]:border [&_th]:border-light-outline-variant [&_td]:border-light-outline-variant [&_th]:px-2 [&_td]:px-2 [&_th]:py-1 [&_td]:py-1">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
