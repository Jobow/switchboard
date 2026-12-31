import { describe, expect, it } from "vitest";
import { usesWorkspaceShell } from "./workspaceShell";

describe("usesWorkspaceShell", () => {
  it("keeps Chat, Usage, Profile, and every admin route in the AppRail shell", () => {
    expect(usesWorkspaceShell("/")).toBe(true);
    expect(usesWorkspaceShell("/usage")).toBe(true);
    expect(usesWorkspaceShell("/profile")).toBe(true);
    expect(usesWorkspaceShell("/admin")).toBe(true);
    expect(usesWorkspaceShell("/admin/users")).toBe(true);
    expect(usesWorkspaceShell("/admin/routing")).toBe(true);
    expect(usesWorkspaceShell("/admin/host")).toBe(true);
    expect(usesWorkspaceShell("/admin/usage")).toBe(true);
    expect(usesWorkspaceShell("/admin/audit")).toBe(true);
  });
});
