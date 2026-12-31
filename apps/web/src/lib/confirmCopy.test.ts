import { describe, expect, it } from "vitest";
import { confirmCopy } from "./confirmCopy";

describe("confirmCopy", () => {
  it("names the host and routing restore consequences", () => {
    expect(confirmCopy("host-reset")).toEqual({
      title: "Restore host defaults?",
      description:
        "This replaces the current host limits with switchboard.toml values.",
      confirmLabel: "Reset to TOML",
    });
    expect(confirmCopy("routing-reset").confirmLabel).toBe("Reset to TOML");
  });

  it("includes the account or chat name on destructive confirms", () => {
    expect(confirmCopy("user-disable", { name: "isabai" }).description).toContain(
      "isabai",
    );
    expect(confirmCopy("user-revoke", { name: "isabai" }).title).toContain(
      "Revoke",
    );
    expect(confirmCopy("chat-delete", { name: "Budget notes" }).description).toContain(
      "Budget notes",
    );
    expect(confirmCopy("sign-out").confirmLabel).toBe("Sign out");
  });
});
