"use client";

import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

// Form-level submit/server error region, fed by react-hook-form's `root` error
// (form.setError("root", ...)). Field validation stays on FormField's `error`.
export function FormError({
  message,
  className,
}: {
  message?: string;
  className?: string;
}) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className={className}>
      <TriangleAlert />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
