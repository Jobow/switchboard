import { describe, expect, it } from "vitest";
import type { StatusPayload } from "@/components/chat/types";
import {
  hostRuntimeViews,
  hostStatusPhrase,
  passwordHelp,
  profileView,
  samplingSummary,
  usageSummary,
} from "./profileView";

const STATUS: StatusPayload = {
  auth_enabled: true,
  local_backend: "ollama",
  local_first: true,
  ollama: {
    up: true,
    model: "qwen2.5:1.5b-hybrid",
    models: [],
    detail: "ok",
  },
  unsloth: { up: false, model: "qwen2.5:3b", detail: "down" },
  cloud: {
    up: false,
    model: "gemini-flash",
    configured: false,
    detail: "missing key",
  },
};

describe("profileView", () => {
  it("formats identity fields from the signed-in account", () => {
    const view = profileView({
      id: "u1",
      username: "linkedin_demo",
      role: "user",
      created_at: "2026-12-16T10:00:00+00:00",
      last_login_at: "2026-12-24T12:00:00+00:00",
    });
    expect(view.username).toBe("linkedin_demo");
    expect(view.initial).toBe("L");
    expect(view.roleLabel).toBe("Member");
    expect(view.createdLabel).not.toBe("Not recorded");
    expect(view.lastLoginLabel).not.toBe("Not recorded");
    expect(view.createdLabel).toBe(
      new Date("2026-12-16T10:00:00+00:00").toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
    expect(view.lastLoginLabel).toBe(
      new Date("2026-12-24T12:00:00+00:00").toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
  });

  it("falls back when the account is missing", () => {
    expect(profileView(null)).toMatchObject({
      username: "Account",
      initial: "A",
      roleLabel: "Member",
      createdLabel: "Not recorded",
      lastLoginLabel: "Not recorded",
    });
  });

  it("labels ops roles and missing timestamps", () => {
    expect(
      profileView({
        id: "a1",
        username: "boss",
        role: "admin",
      }).roleLabel,
    ).toBe("Admin");
    expect(
      profileView({
        id: "o1",
        username: "ops",
        role: "operator",
        created_at: "not-a-date",
        last_login_at: null,
      }),
    ).toMatchObject({
      roleLabel: "Operator",
      createdLabel: "Not recorded",
      lastLoginLabel: "Not recorded",
    });
  });
});

describe("hostStatusPhrase", () => {
  it("turns compact host labels into readable phrases", () => {
    expect(hostStatusPhrase("local+cloud")).toBe("Local and cloud ready");
    expect(hostStatusPhrase("local")).toBe("Local ready");
    expect(hostStatusPhrase("cloud")).toBe("Cloud ready");
    expect(hostStatusPhrase("down")).toBe("Host down");
    expect(hostStatusPhrase("unreachable")).toBe("Host unreachable");
    expect(hostStatusPhrase("signed out")).toBe("Signed out");
    expect(hostStatusPhrase("offline")).toBe("Checking host");
  });
});

describe("passwordHelp", () => {
  it("points admins at Users and members at an admin", () => {
    expect(passwordHelp("admin")).toMatch(/Admin/);
    expect(passwordHelp("user")).toMatch(/admin/i);
    expect(passwordHelp("operator")).toMatch(/admin/i);
  });
});

describe("samplingSummary", () => {
  it("uses readable temperature and reply length labels", () => {
    expect(samplingSummary(0.4, 512)).toBe("Temperature 0.4 · Medium replies");
    expect(samplingSummary(0.2, 64)).toBe("Temperature 0.2 · Short replies");
  });
});

describe("hostRuntimeViews", () => {
  it("marks up, down, and unconfigured cloud without relying on color alone", () => {
    const rows = hostRuntimeViews(STATUS);
    expect(rows).toEqual([
      {
        id: "ollama",
        label: "Ollama",
        model: "qwen2.5:1.5b-hybrid",
        health: "up",
        healthLabel: "Up",
        tone: "ok",
      },
      {
        id: "unsloth",
        label: "Unsloth",
        model: "qwen2.5:3b",
        health: "down",
        healthLabel: "Down",
        tone: "warn",
      },
      {
        id: "cloud",
        label: "Cloud",
        model: "gemini-flash",
        health: "unconfigured",
        healthLabel: "Not configured",
        tone: "neutral",
      },
    ]);
  });

  it("treats a configured cloud outage as down", () => {
    const rows = hostRuntimeViews({
      ...STATUS,
      cloud: { ...STATUS.cloud, configured: true, up: false },
    });
    expect(rows[2]).toMatchObject({
      health: "down",
      healthLabel: "Down",
      tone: "warn",
    });
  });

  it("returns an empty list when status is missing", () => {
    expect(hostRuntimeViews(null)).toEqual([]);
  });

  it("treats a missing Unsloth payload as down", () => {
    const rows = hostRuntimeViews({ ...STATUS, unsloth: undefined });
    expect(rows[1]).toMatchObject({
      id: "unsloth",
      model: "Unsloth",
      health: "down",
      healthLabel: "Down",
    });
  });
});

describe("usageSummary", () => {
  it("formats request counts and error rate", () => {
    expect(usageSummary({ requests: 226, error_rate: 0.035 })).toBe(
      "226 requests · 3.5% errors",
    );
  });

  it("uses a dash when metrics are missing", () => {
    expect(usageSummary(null)).toBe("—");
    expect(usageSummary(undefined)).toBe("—");
  });
});
