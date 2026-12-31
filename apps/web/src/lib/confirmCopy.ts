export type ConfirmKind =
  | "host-reset"
  | "routing-reset"
  | "user-disable"
  | "user-revoke"
  | "chat-delete"
  | "sign-out";

export type ConfirmCopy = {
  title: string;
  description: string;
  confirmLabel: string;
};

export function confirmCopy(
  kind: ConfirmKind,
  extra?: { name?: string },
): ConfirmCopy {
  const name = extra?.name?.trim() || "this item";
  switch (kind) {
    case "host-reset":
      return {
        title: "Restore host defaults?",
        description:
          "This replaces the current host limits with switchboard.toml values.",
        confirmLabel: "Reset to TOML",
      };
    case "routing-reset":
      return {
        title: "Restore routing defaults?",
        description:
          "This replaces the current routing policy with switchboard.toml values.",
        confirmLabel: "Reset to TOML",
      };
    case "user-disable":
      return {
        title: `Disable ${name}?`,
        description: `${name} will not be able to sign in until an admin reactivates the account.`,
        confirmLabel: "Disable",
      };
    case "user-revoke":
      return {
        title: `Revoke sessions for ${name}?`,
        description: `${name} will be signed out of every active session.`,
        confirmLabel: "Revoke",
      };
    case "chat-delete":
      return {
        title: "Delete this chat?",
        description: `${name} will be removed from this workspace.`,
        confirmLabel: "Delete",
      };
    case "sign-out":
      return {
        title: "Sign out?",
        description: "You will need to sign in again to use Switchboard.",
        confirmLabel: "Sign out",
      };
  }
}
