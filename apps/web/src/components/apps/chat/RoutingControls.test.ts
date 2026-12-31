import { describe, expect, it } from "vitest";
import { AUTO_ROUTE_HINT, ROUTE_OPTIONS } from "./RoutingControls";

describe("RoutingControls Auto copy", () => {
  it("mentions score escalation and slot-full overflow", () => {
    const auto = ROUTE_OPTIONS.find((item) => item.value === "auto");
    expect(AUTO_ROUTE_HINT).toMatch(/prompt needs it/i);
    expect(AUTO_ROUTE_HINT).toMatch(/local slot is full/i);
    expect(AUTO_ROUTE_HINT).toMatch(/overflows to cloud immediately/i);
    expect(auto?.hint).toBe(AUTO_ROUTE_HINT);
  });
});

