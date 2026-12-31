"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmCopy, type ConfirmKind } from "@/lib/confirmCopy";

export default function ConfirmDialog({
  open,
  kind,
  name,
  busy,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  kind: ConfirmKind;
  name?: string;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const copy = confirmCopy(kind, { name });
  const destructive =
    kind === "user-disable" || kind === "user-revoke" || kind === "chat-delete";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-xl"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            className="rounded-xl"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Working…" : copy.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
