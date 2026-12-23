import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function NewProjectButton({ label = "New app" }: { label?: string }) {
  return (
    <Button asChild size="sm">
      <Link href="/new/app">
        <Plus className="size-3.5" />
        {label}
      </Link>
    </Button>
  );
}
