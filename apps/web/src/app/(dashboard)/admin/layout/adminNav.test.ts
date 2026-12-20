import { describe, expect, it } from "vitest";
import { ADMIN_NAV, isAdminNavActive } from "./adminNav";

describe("ADMIN_NAV", () => {
  it("includes Audit and Usage under the Admin heading", () => {
    const admin = ADMIN_NAV.find((section) => section.heading === "Admin");
    const names = (admin?.items || []).map((item) => item.name);
    expect(names).toEqual(
      expect.arrayContaining(["Overview", "Users", "Routing", "Host", "Usage", "Audit"]),
    );
  });

  it("marks nested admin paths as active", () => {
    const usage = ADMIN_NAV[0].items.find((item) => item.href === "/admin/usage");
    expect(usage).toBeTruthy();
    expect(isAdminNavActive("/admin/usage", usage!)).toBe(true);
    expect(isAdminNavActive("/usage", usage!)).toBe(false);
  });
});
