import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  title: string;
  error?: Error | unknown;
  className?: string;
}

export function ErrorState({ title, error, className }: ErrorStateProps) {
  const errorMessage =
    error instanceof Error ? error.message : "An unexpected error occurred";

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-8 text-center",
        className,
      )}
    >
      <AlertCircle className="h-6 w-6 text-destructive" />
      <p className="text-sm font-medium text-destructive">{title}</p>
      <p className="text-xs text-muted-foreground">{errorMessage}</p>
    </div>
  );
}
