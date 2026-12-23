"use client";

import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const MODAL_SIZES = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-xl",
} as const;

export type ModalSize = keyof typeof MODAL_SIZES;

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  size?: ModalSize;
  // Footer actions (e.g. Cancel / Confirm). Rendered in the muted footer bar.
  footer?: ReactNode;
  children: ReactNode;
  // Extra classes on the dialog body wrapper (the area between header and
  // footer). The body keeps the dialog's default padding so edge-to-edge
  // children use `-mx-4` to reach the content edges.
  bodyClassName?: string;
}

// Reusable centered modal: sized DialogContent + header (title/description) +
// body + optional footer. Wraps the shadcn Dialog so callers don't fight its
// padding/footer-margin model. Use for create/edit/confirm flows that want a
// centered dialog (the source picker, tenant creation, ...). For long forms
// that should slide in from the side, prefer ResourceSheet instead.
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  size = "md",
  footer,
  children,
  bodyClassName,
}: ModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={MODAL_SIZES[size]}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className={cn("flex flex-col", bodyClassName)}>{children}</div>
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
