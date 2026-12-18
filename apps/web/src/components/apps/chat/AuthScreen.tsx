"use client";

import { FormEvent, useState } from "react";
import { useTheme } from "next-themes";
import { Icon } from "@iconify/react";
import FullLogo from "@/app/(dashboard)/layout/shared/logo/FullLogo";
import CardBox from "@/components/shared/CardBox";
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
    <div className="h-screen w-full flex justify-center items-center bg-lightprimary relative">
      <button
        type="button"
        aria-label="Toggle color theme"
        className="absolute top-4 right-4 z-20 inline-flex items-center justify-center w-9 h-9 rounded-full bg-background border border-ld text-ld hover:bg-lightprimary hover:text-primary"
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

      <div className="md:min-w-[450px] min-w-[min(100%,22rem)] px-4">
        <CardBox>
          <div className="flex justify-center mb-4">
            <FullLogo />
          </div>
          <p className="text-sm text-charcoal text-center mb-6">
            Sign in to this host. Public signup is closed — ask an admin for an
            account.
          </p>

          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div>
              <div className="mb-2 block">
                <Label htmlFor="username" className="font-medium">
                  Username
                </Label>
              </div>
              <Input
                id="username"
                type="text"
                placeholder="Enter your username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div>
              <div className="mb-2 block">
                <Label htmlFor="password" className="font-medium">
                  Password
                </Label>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pr-12"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-darklink hover:text-primary"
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
              <p className="text-sm text-error" role="alert">
                {error}
              </p>
            ) : null}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Signing in…" : "Sign In"}
            </Button>
          </form>
        </CardBox>
      </div>
    </div>
  );
}
