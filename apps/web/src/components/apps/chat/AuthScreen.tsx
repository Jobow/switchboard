"use client";

import { FormEvent, useState } from "react";
import { useTheme } from "next-themes";
import { useApp } from "@/context/AppContext";

export default function AuthScreen() {
  const { login, register } = useApp();
  const { theme, setTheme } = useTheme();
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (username.trim().length < 3) {
      setError("Username must be at least 3 characters.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (mode === "create" && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    const result =
      mode === "create"
        ? await register(username.trim(), password)
        : await login(username.trim(), password);
    setBusy(false);
    if (!result.ok) setError(result.message);
  }

  const inputClass =
    "w-full px-4 py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:border-light-primary dark:focus:border-dark-primary focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary";

  return (
    <div className="h-dvh relative overflow-hidden bg-light-background dark:bg-dark-background text-light-on-background dark:text-dark-on-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_10%_0%,rgba(0,112,243,0.16),transparent_55%),radial-gradient(ellipse_70%_50%_at_100%_100%,rgba(8,8,64,0.14),transparent_50%)] dark:bg-[radial-gradient(ellipse_80%_60%_at_10%_0%,rgba(96,165,250,0.12),transparent_55%),radial-gradient(ellipse_70%_50%_at_100%_100%,rgba(8,8,64,0.55),transparent_50%)]"
      />

      <button
        type="button"
        aria-label="Toggle color theme"
        className="absolute top-4 right-4 z-20 inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface/90 dark:bg-dark-surface/90 border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container backdrop-blur-sm"
        onClick={() =>
          setTheme((prev) => (prev === "light" ? "dark" : "light"))
        }
      >
        <span className="material-symbols-outlined text-lg">
          {theme === "dark" ? "light_mode" : "dark_mode"}
        </span>
      </button>

      <div className="relative h-full grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {/* Brand plane — hero signal */}
        <aside className="relative hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-brand-navy text-on-brand-navy overflow-hidden">
          <div
            aria-hidden
            className="absolute inset-0 opacity-40 bg-[radial-gradient(circle_at_20%_20%,rgba(0,112,243,0.55),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(255,255,255,0.08),transparent_40%)]"
          />
          <div className="relative flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 font-title text-title-md ring-1 ring-white/20">
              S
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/10 font-label text-label-sm tracking-wide">
              local
            </span>
          </div>

          <div className="relative max-w-lg space-y-4">
            <h1 className="font-headline text-display-md tracking-tight text-balance">
              Switchboard
            </h1>
            <p className="font-body text-body-lg text-white/80 text-pretty max-w-md">
              Team chat on this host. Route prompts automatically across local
              GPU nodes and cloud models — without pasting keys into the browser.
            </p>
            <ul className="pt-2 flex flex-col gap-2 font-label text-label-md text-white/70">
              <li className="inline-flex items-center gap-2">
                <span className="material-symbols-outlined text-base" aria-hidden>
                  hub
                </span>
                Auto local+cloud routing
              </li>
              <li className="inline-flex items-center gap-2">
                <span className="material-symbols-outlined text-base" aria-hidden>
                  lock
                </span>
                Session auth stays on the host
              </li>
              <li className="inline-flex items-center gap-2">
                <span className="material-symbols-outlined text-base" aria-hidden>
                  speed
                </span>
                Prefer local latency when it can answer
              </li>
            </ul>
          </div>

          <p className="relative font-code text-code-sm text-white/45">
            /api/switchboard · private team gateway
          </p>
        </aside>

        {/* Auth form */}
        <div className="relative flex flex-col items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-md flex flex-col gap-6">
            <div className="lg:hidden flex flex-col items-center text-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-navy text-on-brand-navy font-title text-title-md">
                S
              </span>
              <div>
                <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tracking-tight">
                  Switchboard
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Team chat · local and cloud
                </p>
              </div>
            </div>

            <form
              onSubmit={onSubmit}
              className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface/95 dark:bg-dark-surface/95 shadow-sm backdrop-blur-sm p-6 sm:p-7 flex flex-col gap-5"
            >
              <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container">
                <button
                  type="button"
                  className={`rounded-full px-3 py-2 font-label text-label-md transition-colors ${
                    mode === "signin"
                      ? "bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-sm"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                  }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className={`rounded-full px-3 py-2 font-label text-label-md transition-colors ${
                    mode === "create"
                      ? "bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-sm"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                  onClick={() => {
                    setMode("create");
                    setError(null);
                  }}
                >
                  Create account
                </button>
              </div>

              <div className="hidden lg:block">
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
                  {mode === "signin" ? "Welcome back" : "Join Switchboard"}
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 text-pretty">
                  Your account keeps threads private on this host. The cloud API
                  key never leaves the server.
                </p>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Username
                </span>
                <input
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ada"
                  className={inputClass}
                  required
                  minLength={3}
                  maxLength={32}
                />
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant px-1">
                  3–32 characters · letters, numbers, . _ -
                </span>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Password
                </span>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      mode === "signin" ? "current-password" : "new-password"
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className={`${inputClass} pr-12`}
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <span className="material-symbols-outlined text-lg">
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </label>

              {mode === "create" ? (
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Confirm password
                  </span>
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className={inputClass}
                    required
                    minLength={8}
                  />
                </label>
              ) : null}

              {error ? (
                <p
                  className="rounded-full bg-light-error-container px-4 py-2 font-body text-body-sm text-light-error"
                  role="alert"
                >
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-lg hover:bg-light-primary dark:hover:bg-dark-primary disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <>
                    <span
                      className="material-symbols-outlined text-lg animate-spin"
                      aria-hidden
                    >
                      progress_activity
                    </span>
                    Please wait…
                  </>
                ) : mode === "signin" ? (
                  "Sign in"
                ) : (
                  "Create account"
                )}
              </button>
            </form>

            <p className="text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Private to your team network · no cloud keys in the browser
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
