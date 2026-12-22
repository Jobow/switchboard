import { describe, expect, it } from "vitest";
import { adminErrorMessage } from "@/lib/adminErrors";

describe("adminErrorMessage", () => {
  it("prefers API detail text", async () => {
    const res = new Response(JSON.stringify({ detail: "rate limit exceeded" }), {
      status: 429,
    });
    expect(await adminErrorMessage(res, "Load failed")).toBe("rate limit exceeded");
  });

  it("falls back when the body has no message", async () => {
    const res = new Response("nope", { status: 500 });
    expect(await adminErrorMessage(res, "Load failed")).toBe("Load failed");
  });
});
