"use client";

import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiError } from "@/lib/api-error";

type Props = {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  confirmationText: string;
  confirmLabel?: string;
  pendingLabel?: string;
  onConfirm: () => Promise<void>;
  onSuccess?: () => void;
  successMessage?: string;
};

// Type-the-name-to-confirm soft delete. Same pattern as Vercel / Railway /
// Render. Confirm button is disabled until the input value === the resource
// identifier exactly. Resets on close so re-opening always starts empty.
export function DeleteWithConfirmationDialog({
  trigger,
  title,
  description,
  confirmationText,
  confirmLabel = "Delete",
  pendingLabel = "Deleting...",
  onConfirm,
  onSuccess,
  successMessage,
}: Props) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) setTyped("");
  }

  async function handleConfirm() {
    setPending(true);
    try {
      await onConfirm();
      if (successMessage) toast.success(successMessage);
      setOpen(false);
      setTyped("");
      onSuccess?.();
    } catch (err) {
      toast.error(toErrorMessage(err));
    } finally {
      setPending(false);
    }
  }

  function toErrorMessage(err: unknown): string {
    if (typeof err === "object" && err !== null && "value" in err) {
      return extractApiError(err as { status: unknown; value: unknown });
    }
    return err instanceof Error ? err.message : String(err);
  }

  const matched = typed === confirmationText;

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor="delete-confirmation-input">
            Type{" "}
            <span className="font-mono text-foreground">
              {confirmationText}
            </span>{" "}
            to confirm
          </Label>
          <Input
            id="delete-confirmation-input"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={confirmationText}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!matched || pending}
            onClick={(e) => {
              e.preventDefault();
              void handleConfirm();
            }}
          >
            {pending ? pendingLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
