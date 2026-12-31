import { describe, expect, it } from "vitest";
import { adminSectionItems, isAdminNavActive } from "./adminNav";

describe("adminSectionItems", () => {
  it("exposes only the six admin destinations for the compact section nav", () => {
    const items = adminSectionItems();
    expect(items.map((item) => item.name)).toEqual([
      "Overview",
      "Users",
      "Routing",
      "Host",
      "Usage",
      "Audit",
    ]);
    expect(items.map((item) => item.href)).toEqual([
      "/admin",
      "/admin/users",
      "/admin/routing",
      "/admin/host",
      "/admin/usage",
      "/admin/audit",
    ]);
  });

  it("marks the matching admin section active without treating workspace usage as admin usage", () => {
    const items = adminSectionItems();
    const overview = items.find((item) => item.href === "/admin");
    const usage = items.find((item) => item.href === "/admin/usage");
    expect(overview).toBeTruthy();
    expect(usage).toBeTruthy();
    expect(isAdminNavActive("/admin", overview!)).toBe(true);
    expect(isAdminNavActive("/admin/users", overview!)).toBe(false);
    expect(isAdminNavActive("/admin/usage", usage!)).toBe(true);
    expect(isAdminNavActive("/usage", usage!)).toBe(false);
  });
});
