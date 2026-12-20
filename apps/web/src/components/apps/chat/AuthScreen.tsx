"use client";

import { FormEvent, useState } from "react";
import { useTheme } from "next-themes";
import { Icon } from "@iconify/react";
import FullLogo from "@/app/(dashboard)/layout/shared/logo/FullLogo";
import CardBox from "@/components/shared/CardBox";
import ColorThemePicker from "@/components/shared/ColorThemePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApp } from "@/context/AppContext";

export default function AuthScreen() {
  const { login } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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
    setBusy(true);
    const result = await login(username.trim(), password);
    setBusy(false);
    if (!result.ok) setError(result.message);
  }

  return (
    <div className="min-h-dvh w-full flex flex-col justify-center items-center px-4 py-10 bg-gradient-to-br from-light-surface-container-low via-background to-lightprimary/45 dark:from-darkgray dark:via-dark dark:to-darkmuted relative">
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        <ColorThemePicker variant="icon" align="end" />
        <button
          type="button"
          aria-label="Toggle color theme"
          className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-background/90 border border-border text-link dark:text-darklink shadow-2xs hover:bg-lightprimary hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        onClick={() =>
          setTheme(resolvedTheme === "dark" ? "light" : "dark")
        }
      >
        <Icon
          icon={
            resolvedTheme === "dark"
              ? "solar:sun-bold-duotone"
              : "solar:moon-bold-duotone"
          }
          height={18}
        />
        </button>
      </div>

      <div className="w-full max-w-[420px]">
        <CardBox className="border border-border/80 shadow-lg !p-7 sm:!p-8">
          <div className="flex flex-col items-center text-center mb-7">
            <FullLogo />
            <h1 className="mt-5 text-xl font-semibold tracking-tight text-dark dark:text-white">
              Sign in to Switchboard
            </h1>
            <p className="mt-1.5 text-sm text-darklink leading-relaxed">
              Local GPU &amp; cloud routing host. Public signup is closed — ask an
              admin for an account.
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
            <div>
              <Label htmlFor="username" className="font-medium text-dark dark:text-white">
                Username
              </Label>
              <Input
                id="username"
                type="text"
                placeholder="Enter your username"
                autoComplete="username"
                autoFocus
                className="mt-1.5"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                disabled={busy}
                required
              />
            </div>

            <div>
              <Label htmlFor="password" className="font-medium text-dark dark:text-white">
                Password
              </Label>
              <div className="relative mt-1.5">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pr-11"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  disabled={busy}
                  required
                />
                <button
                  type="button"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-darklink hover:text-primary hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  <Icon
                    icon={
                      showPassword
                        ? "solar:eye-closed-outline"
                        : "solar:eye-outline"
                    }
                    height={18}
                  />
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-error/30 bg-lighterror/70 dark:bg-error/15 px-3.5 py-2.5 text-sm text-error"
              >
                <Icon
                  icon="solar:danger-circle-linear"
                  height={18}
                  width={18}
                  className="shrink-0 mt-0.5"
                />
                <span>{error}</span>
              </div>
            ) : null}

            <Button type="submit" className="w-full mt-1 h-10 rounded-xl" disabled={busy}>
              {busy ? (
                <>
                  <Icon icon="solar:refresh-linear" height={17} className="animate-spin" />
                  Signing in…
                </>
              ) : (
                "Sign In"
              )}
            </Button>
          </form>
        </CardBox>
      </div>
    </div>
  );
}
