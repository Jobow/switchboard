"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  apiFetch,
  DEFAULT_ROUTING,
  type AccountUser,
  type RoutingSettings,
} from "@/lib/api";
import type { MetricsPayload, StatusPayload } from "@/components/chat/types";
import { ToastProvider } from "@/context/ToastContext";

type AuthResult = { ok: boolean; message: string };

type AppContextValue = {
  token: string;
  user: AccountUser | null;
  authReady: boolean;
  routing: RoutingSettings;
  status: StatusPayload | null;
  metrics: MetricsPayload | null;
  statusLabel: string;
  settingsOpen: boolean;
  routingOpen: boolean;
  paramsPanelOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  setRoutingOpen: (open: boolean) => void;
  setParamsPanelOpen: (open: boolean) => void;
  refreshMeta: () => Promise<void>;
  register: (username: string, password: string) => Promise<AuthResult>;
  login: (username: string, password: string) => Promise<AuthResult>;
  logout: () => Promise<void>;
  saveRouting: (next: RoutingSettings) => Promise<AuthResult>;
};

const AppContext = createContext<AppContextValue | null>(null);

function asRouting(raw: Partial<RoutingSettings> | undefined): RoutingSettings {
  const route = raw?.route;
  const profile = raw?.profile;
  return {
    route: route === "ollama" || route === "cloud" || route === "auto" ? route : "auto",
    profile:
      profile === "code" || profile === "concise" || profile === "chat"
        ? profile
        : "chat",
    temperature:
      typeof raw?.temperature === "number" ? raw.temperature : DEFAULT_ROUTING.temperature,
    max_completion_tokens:
      typeof raw?.max_completion_tokens === "number"
        ? raw.max_completion_tokens
        : DEFAULT_ROUTING.max_completion_tokens,
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [routing, setRouting] = useState<RoutingSettings>(DEFAULT_ROUTING);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [metrics, setMetrics] = useState<MetricsPayload | null>(null);
  const [statusLabel, setStatusLabel] = useState("offline");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [routingOpen, setRoutingOpen] = useState(false);
  const [paramsPanelOpen, setParamsPanelOpen] = useState(false);

  const refreshMeta = useCallback(async () => {
    try {
      const [statusRes, metricsRes] = await Promise.all([
        apiFetch("/status", "session"),
        apiFetch("/metrics", "session"),
      ]);
      if (statusRes.status === 401) {
        setUser(null);
        setStatusLabel("signed out");
        setStatus(null);
        setMetrics(null);
        return;
      }
      if (statusRes.ok) {
        const body = await statusRes.json();
        const payload = body.data as StatusPayload;
        setStatus(payload);
        setStatusLabel(
          payload.ollama.up
            ? payload.cloud.up
              ? "local+cloud"
              : "local"
            : payload.cloud.up
              ? "cloud"
              : "down",
        );
      }
      if (metricsRes.ok) {
        const body = await metricsRes.json();
        setMetrics(body.data as MetricsPayload);
      }
    } catch {
      setStatusLabel("unreachable");
    }
  }, []);

  const applySession = useCallback(
    (body: { data?: { user?: AccountUser; settings?: Partial<RoutingSettings> } }) => {
      const nextUser = body.data?.user;
      if (!nextUser?.username) return;
      setUser(nextUser);
      setRouting(asRouting(body.data?.settings));
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const response = await apiFetch("/auth/me", "session");
        if (response.ok) {
          const body = await response.json();
          if (!cancelled) applySession(body);
          await refreshMeta();
        }
      } catch {
        if (!cancelled) setStatusLabel("unreachable");
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [applySession, refreshMeta]);

  const submitAuth = useCallback(
    async (path: string, username: string, password: string): Promise<AuthResult> => {
      try {
        const response = await apiFetch(path, "session", {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail =
            typeof body.detail === "string"
              ? body.detail
              : "Could not sign in.";
          return { ok: false, message: detail };
        }
        applySession(body);
        await refreshMeta();
        return { ok: true, message: "Signed in." };
      } catch {
        return {
          ok: false,
          message: "Could not reach Switchboard. Is the API running on :8080?",
        };
      }
    },
    [applySession, refreshMeta],
  );

  const register = useCallback(
    (username: string, password: string) =>
      submitAuth("/auth/register", username, password),
    [submitAuth],
  );

  const login = useCallback(
    (username: string, password: string) =>
      submitAuth("/auth/login", username, password),
    [submitAuth],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", "session", { method: "POST" });
    } catch {
      /* still clear the local session */
    }
    setUser(null);
    setStatus(null);
    setMetrics(null);
    setStatusLabel("signed out");
  }, []);

  const saveRouting = useCallback(
    async (next: RoutingSettings): Promise<AuthResult> => {
      try {
        const response = await apiFetch("/auth/settings", "session", {
          method: "PUT",
          body: JSON.stringify(next),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          return {
            ok: false,
            message: typeof body.detail === "string" ? body.detail : "Could not save routing.",
          };
        }
        setRouting(asRouting(body.data));
        return { ok: true, message: "Routing saved." };
      } catch {
        return { ok: false, message: "Could not reach the API." };
      }
    },
    [],
  );

  const value = useMemo(
    () => ({
      token: user ? "session" : "",
      user,
      authReady,
      routing,
      status,
      metrics,
      statusLabel,
      settingsOpen,
      routingOpen,
      paramsPanelOpen,
      setSettingsOpen,
      setRoutingOpen,
      setParamsPanelOpen,
      refreshMeta,
      register,
      login,
      logout,
      saveRouting,
    }),
    [
      user,
      authReady,
      routing,
      status,
      metrics,
      statusLabel,
      settingsOpen,
      routingOpen,
      paramsPanelOpen,
      refreshMeta,
      register,
      login,
      logout,
      saveRouting,
    ],
  );

  return (
    <ToastProvider>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </ToastProvider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used within AppProvider");
  }
  return ctx;
}
