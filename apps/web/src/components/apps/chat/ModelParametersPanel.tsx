"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import {
  profileLabel,
  routeLabel,
  type RoutingSettings,
} from "@/lib/api";
import { resetRoutingSampling } from "@/lib/routingPresets";
import { applyProfileDefaults } from "@/lib/sampling";
import { useToast } from "@/context/ToastContext";
import RoutingControls from "./RoutingControls";

type Props = {
  onClose: () => void;
  className?: string;
};

export default function ModelParametersPanel({ onClose, className = "" }: Props) {
  const { routing, saveRouting, status } = useApp();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<RoutingSettings>(routing);
  const [busy, setBusy] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDraft(routing);
  }, [routing]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  async function persist(next: RoutingSettings, toastMsg?: string) {
    setDraft(next);
    setBusy(true);
    const result = await saveRouting(next);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      setDraft(routing);
      return;
    }
    if (toastMsg) showToast(toastMsg);
  }

  function onChange(next: RoutingSettings) {
    const routeChanged = next.route !== draft.route;
    const profileChanged = next.profile !== draft.profile;
    const samplingChanged =
      next.temperature !== draft.temperature ||
      next.max_completion_tokens !== draft.max_completion_tokens;

    if (routeChanged || profileChanged) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void persist(
        next,
        routeChanged
          ? `Routing: ${routeLabel(next.route)}`
          : `Mode: ${profileLabel(next.profile)}`,
      );
      return;
    }

    if (samplingChanged) {
      setDraft(next);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void persist(next);
      }, 250);
    }
  }

  return (
    <aside
      aria-label="Model settings and parameters"
      className={`bg-light-surface-container-low/90 dark:bg-dark-surface-container-low/80 border-t xl:border-t-0 xl:border-l border-light-outline-variant/70 dark:border-dark-outline-variant/70 p-5 flex flex-col gap-4 min-h-0 overflow-y-auto backdrop-blur-md ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
          Model &amp; Parameters
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            className="px-2 py-1 rounded-full text-light-primary dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm disabled:opacity-50"
            onClick={() =>
              void persist(
                applyProfileDefaults(resetRoutingSampling(draft), status?.profiles),
                "Parameters reset",
              )
            }
          >
            Reset
          </button>
          <button
            type="button"
            aria-label="Close parameters panel"
            className="w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={onClose}
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              close
            </span>
          </button>
        </div>
      </div>

      <RoutingControls
        value={draft}
        busy={busy}
        layout="panel"
        onChange={onChange}
      />
    </aside>
  );
}
