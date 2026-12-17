"use client";

import { useToast } from "@/context/ToastContext";

export default function Toast() {
  const { message } = useToast();
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed top-4 right-4 sm:top-5 sm:right-6 z-50 px-4 py-2 rounded-full bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface shadow-lg font-label text-label-md flex items-center gap-2 max-w-[min(24rem,calc(100vw-2rem))]"
    >
      <span className="material-symbols-outlined text-base shrink-0" aria-hidden>
        check_circle
      </span>
      <span className="truncate">{message}</span>
    </div>
  );
}
